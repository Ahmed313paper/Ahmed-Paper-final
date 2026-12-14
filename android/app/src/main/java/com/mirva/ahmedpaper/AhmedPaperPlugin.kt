package com.mirva.ahmedpaper

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import android.webkit.MimeTypeMap
import androidx.activity.result.ActivityResult
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.getcapacitor.Bridge
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.UUID
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong
import java.util.zip.ZipFile
import kotlin.math.roundToInt

/**
 * MIRVA — Ahmed's Paper Native Capacitor Plugin (`AhmedPaperNative`).
 * Provides offline-first native Android document intake (cold start + warm resume),
 * storage permission management, device library scanning, persistent
 * Download/MIRVA/AhmedsPaper output saving, FileProvider sharing,
 * APK self-update installation, and single-pulse debounced haptics.
 */
@CapacitorPlugin(
    name = "AhmedPaperNative",
    permissions = [
        Permission(
            alias = "storage",
            strings = [
                Manifest.permission.READ_EXTERNAL_STORAGE,
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ]
        ),
        Permission(
            alias = "camera",
            strings = [
                Manifest.permission.CAMERA
            ]
        )
    ]
)
class AhmedPaperPlugin : Plugin() {

    private val ioExecutor: ExecutorService = Executors.newCachedThreadPool()
    private val pdfRenderExecutor: ExecutorService = Executors.newFixedThreadPool(2)
    private val lastVibrateElapsedMs = AtomicLong(0L)
    @Volatile
    private var pendingCameraOutputFile: File? = null

    private data class NativePdfSession(
        val canonicalPath: String,
        val lastModified: Long,
        val length: Long,
        val fileHash: String,
        val pfd: ParcelFileDescriptor,
        val renderer: PdfRenderer,
        val pageCount: Int,
        val renderLock: Any = Any()
    ) {
        fun closeQuietly() {
            synchronized(renderLock) {
                try {
                    renderer.close()
                } catch (_: Exception) {
                    // ignore
                }
                try {
                    pfd.close()
                } catch (_: Exception) {
                    // ignore
                }
            }
        }
    }

    private val pdfSessionLock = Any()
    @Volatile
    private var activePdfSession: NativePdfSession? = null

    data class PendingIntentItem(
        val docId: String,
        val uri: Uri,
        val declaredMimeType: String?
    )

    private data class ResolvedDocMeta(
        val mimeType: String,
        val extension: String
    )

    private data class ResolvedIncomingPayload(
        val docId: String,
        val file: File,
        val webUrl: String,
        val mimeType: String,
        val size: Long
    ) {
        fun toJSObject(remainingCount: Int): JSObject {
            return JSObject().apply {
                put("hasDocument", true)
                put("docId", docId)
                put("path", file.absolutePath)
                put("webUrl", webUrl)
                put("name", file.name)
                put("mimeType", mimeType)
                put("size", size)
                put("remainingCount", remainingCount)
            }
        }
    }

    private data class ScannedFileEntry(
        val name: String,
        val path: String,
        val webUrl: String,
        val extension: String,
        val mimeType: String,
        val size: Long,
        val lastModified: Long,
        val folderName: String,
        val folderPath: String,
        val relativeFolder: String
    )

    companion object {
        private const val VIBRATE_COOLDOWN_MS = 350L
        private const val VIBRATE_DURATION_MS = 18L
        private const val MAX_SCAN_DEPTH = 8
        private const val MAX_REDIRECTS = 5
        private const val OUTPUT_RELATIVE_ROOT = "MIRVA/AhmedsPaper"
        private const val EVENT_INCOMING_DOCUMENT = "mirva:incomingDocument"

        private val SUPPORTED_EXTENSIONS = setOf("pdf", "docx", "doc", "pptx", "ppt")
        private val EXCLUDED_DIR_NAMES = setOf(
            "cache",
            "code_cache",
            "thumbnails",
            "lost+found",
            "node_modules",
            "trash",
            ".trash",
            ".thumbnails"
        )

        private val pendingQueue = ConcurrentLinkedQueue<PendingIntentItem>()
        private val pendingResolvedQueue = ConcurrentLinkedQueue<ResolvedIncomingPayload>()

        fun enqueueIncomingIntent(intent: Intent?): List<PendingIntentItem> {
            if (intent == null) return emptyList()
            val action = intent.action ?: return emptyList()
            val declaredMime = intent.type
            val added = ArrayList<PendingIntentItem>()

            when (action) {
                Intent.ACTION_VIEW -> {
                    val uri = intent.data
                    if (uri != null) {
                        val item = PendingIntentItem(UUID.randomUUID().toString(), uri, declaredMime)
                        pendingQueue.add(item)
                        added.add(item)
                    }
                }
                Intent.ACTION_SEND -> {
                    val uri = getParcelableUriExtra(intent, Intent.EXTRA_STREAM) ?: intent.data
                    if (uri != null) {
                        val item = PendingIntentItem(UUID.randomUUID().toString(), uri, declaredMime)
                        pendingQueue.add(item)
                        added.add(item)
                    }
                }
                Intent.ACTION_SEND_MULTIPLE -> {
                    val uris = getParcelableUriListExtra(intent, Intent.EXTRA_STREAM)
                    if (!uris.isNullOrEmpty()) {
                        for (uri in uris) {
                            val item = PendingIntentItem(UUID.randomUUID().toString(), uri, declaredMime)
                            pendingQueue.add(item)
                            added.add(item)
                        }
                    }
                }
            }
            return added
        }

        @Suppress("DEPRECATION")
        private fun getParcelableUriExtra(intent: Intent, key: String): Uri? {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableExtra(key, Uri::class.java)
            } else {
                intent.getParcelableExtra(key)
            }
        }

        @Suppress("DEPRECATION")
        private fun getParcelableUriListExtra(intent: Intent, key: String): ArrayList<Uri>? {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                intent.getParcelableArrayListExtra(key, Uri::class.java)
            } else {
                intent.getParcelableArrayListExtra(key)
            }
        }
    }

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        synchronized(pdfSessionLock) {
            activePdfSession?.closeQuietly()
            activePdfSession = null
        }
        pdfRenderExecutor.shutdownNow()
        ioExecutor.shutdownNow()
    }

    /**
     * Resolves warm-resume ACTION_VIEW / ACTION_SEND / ACTION_SEND_MULTIPLE intents on an IO thread,
     * queues the resolved payloads for getLaunchIntentDocument(), and notifies JS immediately via
     * `mirva:incomingDocument`.
     */
    fun dispatchWarmIncomingDocuments(items: List<PendingIntentItem>) {
        if (items.isEmpty()) return
        ioExecutor.execute {
            for (item in items) {
                try {
                    // Remove raw URI entry if still queued so it isn't copied twice
                    pendingQueue.remove(item)
                    val resolved = resolvePendingItem(item)
                    pendingResolvedQueue.add(resolved)
                    val remaining = pendingResolvedQueue.size + pendingQueue.size
                    notifyListeners(EVENT_INCOMING_DOCUMENT, resolved.toJSObject(remaining), true)
                } catch (_: Exception) {
                    // Leave recoverable error handling to next poll if needed
                }
            }
        }
    }

    /**
     * Consumes the next incoming content:// or file:// document intent (either pre-resolved from
     * warm resume or freshly copied on an IO thread for cold start), detects true document type via
     * magic bytes (PDF / DOCX / PPTX / DOC / PPT / Image), and returns { docId, path, webUrl, name, mimeType, size }.
     */
    @PluginMethod
    fun getLaunchIntentDocument(call: PluginCall) {
        val preResolved = pendingResolvedQueue.poll()
        if (preResolved != null) {
            val remaining = pendingResolvedQueue.size + pendingQueue.size
            call.resolve(preResolved.toJSObject(remaining))
            return
        }

        val item = pendingQueue.poll()
        if (item == null) {
            val empty = JSObject().apply {
                put("hasDocument", false)
                put("docId", JSONObject.NULL)
                put("path", JSONObject.NULL)
                put("webUrl", JSONObject.NULL)
                put("name", JSONObject.NULL)
                put("mimeType", JSONObject.NULL)
                put("size", 0)
                put("remainingCount", 0)
            }
            call.resolve(empty)
            return
        }

        ioExecutor.execute {
            try {
                val resolved = resolvePendingItem(item)
                val remaining = pendingResolvedQueue.size + pendingQueue.size
                call.resolve(resolved.toJSObject(remaining))
            } catch (e: Exception) {
                call.reject("Failed to read incoming document: ${e.message}", e)
            }
        }
    }

    /**
     * Checks whether storage permission is granted:
     * - Android 11+ (API 30+): Environment.isExternalStorageManager()
     * - Android 10 and below (API <= 29): READ_EXTERNAL_STORAGE
     */
    @PluginMethod
    fun checkStoragePermission(call: PluginCall) {
        val res = JSObject().apply {
            put("granted", hasFullStorageAccess())
            put("sdkInt", Build.VERSION.SDK_INT)
        }
        call.resolve(res)
    }

    /**
     * Alias for backwards compatibility with Stage 1 checks.
     */
    @PluginMethod
    fun checkStorageAccess(call: PluginCall) {
        checkStoragePermission(call)
    }

    /**
     * Requests storage permission:
     * - Android 11+ (API 30+): opens Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION
     *   for package:${context.packageName} (with fallback to ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).
     * - Android 10 and below (API <= 29): requests runtime READ/WRITE_EXTERNAL_STORAGE permission.
     */
    @PluginMethod
    fun requestStoragePermission(call: PluginCall) {
        if (hasFullStorageAccess()) {
            call.resolve(JSObject().apply {
                put("granted", true)
                put("openedSettings", false)
            })
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.runOnUiThread {
                try {
                    val intent = Intent(
                        Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:${context.packageName}")
                    )
                    activity.startActivity(intent)
                    call.resolve(JSObject().apply {
                        put("granted", false)
                        put("openedSettings", true)
                    })
                } catch (_: Exception) {
                    try {
                        val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION)
                        activity.startActivity(fallback)
                        call.resolve(JSObject().apply {
                            put("granted", false)
                            put("openedSettings", true)
                        })
                    } catch (ex: Exception) {
                        call.reject("Unable to open All Files Access settings: ${ex.message}", ex)
                    }
                }
            }
        } else {
            requestPermissionForAlias("storage", call, "storagePermissionCallback")
        }
    }

    @PermissionCallback
    private fun storagePermissionCallback(call: PluginCall) {
        call.resolve(JSObject().apply {
            put("granted", hasFullStorageAccess())
            put("openedSettings", false)
        })
    }

    /**
     * Alias for backwards compatibility with Stage 1 callers.
     */
    @PluginMethod
    fun requestStorageAccess(call: PluginCall) {
        requestStoragePermission(call)
    }

    /**
     * Scans shared device storage folders (excluding Android/data, Android/obb, and hidden cache folders)
     * for .pdf, .docx, .doc, .pptx, and .ppt files, returning metadata grouped by folder with format counts.
     */
    @PluginMethod
    fun scanDeviceDocuments(call: PluginCall) {
        ioExecutor.execute {
            try {
                val root = Environment.getExternalStorageDirectory()
                val rootCanonical = try {
                    root.canonicalPath
                } catch (_: Exception) {
                    root.absolutePath
                }

                val visitedDirs = HashSet<String>()
                val allFiles = ArrayList<ScannedFileEntry>()
                val totalCounts = mutableMapOf(
                    "pdf" to 0,
                    "docx" to 0,
                    "doc" to 0,
                    "pptx" to 0,
                    "ppt" to 0
                )

                if (root.exists() && root.isDirectory) {
                    scanDirectoryRecursive(
                        dir = root,
                        rootPath = rootCanonical,
                        depth = 0,
                        visitedDirs = visitedDirs,
                        outFiles = allFiles,
                        totalCounts = totalCounts
                    )
                }

                allFiles.sortByDescending { it.lastModified }

                val grouped = LinkedHashMap<String, MutableList<ScannedFileEntry>>()
                for (entry in allFiles) {
                    grouped.getOrPut(entry.folderPath) { ArrayList() }.add(entry)
                }

                val foldersArray = JSArray()
                for ((folderPath, entries) in grouped) {
                    val folderCounts = mutableMapOf(
                        "pdf" to 0,
                        "docx" to 0,
                        "doc" to 0,
                        "pptx" to 0,
                        "ppt" to 0
                    )
                    val folderFilesArray = JSArray()
                    for (entry in entries) {
                        folderCounts[entry.extension] = (folderCounts[entry.extension] ?: 0) + 1
                        folderFilesArray.put(entry.toJSObject())
                    }
                    val first = entries.first()
                    val folderObj = JSObject().apply {
                        put("folderPath", folderPath)
                        put("folderName", first.folderName)
                        put("relativePath", first.relativeFolder)
                        put("total", entries.size)
                        put("counts", mapToJSObject(folderCounts))
                        put("files", folderFilesArray)
                    }
                    foldersArray.put(folderObj)
                }

                val flatFilesArray = JSArray()
                for (entry in allFiles) {
                    flatFilesArray.put(entry.toJSObject())
                }

                val response = JSObject().apply {
                    put("totalFiles", allFiles.size)
                    put("counts", mapToJSObject(totalCounts))
                    put("folders", foldersArray)
                    put("files", flatFilesArray)
                    put("hasAllFilesAccess", hasFullStorageAccess())
                }
                call.resolve(response)
            } catch (e: Exception) {
                call.reject("Failed to scan device documents: ${e.message}", e)
            }
        }
    }

    /**
     * Lists documents saved in /storage/emulated/0/Download/MIRVA/AhmedsPaper/ for the Downloads tab.
     */
    @PluginMethod
    fun listMirvaDownloads(call: PluginCall) {
        ioExecutor.execute {
            try {
                val downloadsDir =
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val mirvaDir = File(downloadsDir, OUTPUT_RELATIVE_ROOT)
                val rootCanonical = try {
                    Environment.getExternalStorageDirectory().canonicalPath
                } catch (_: Exception) {
                    Environment.getExternalStorageDirectory().absolutePath
                }

                val entries = ArrayList<ScannedFileEntry>()
                val counts = mutableMapOf("pdf" to 0, "docx" to 0, "doc" to 0, "pptx" to 0, "ppt" to 0)
                if (mirvaDir.exists() && mirvaDir.isDirectory) {
                    scanDirectoryRecursive(
                        dir = mirvaDir,
                        rootPath = rootCanonical,
                        depth = 0,
                        visitedDirs = HashSet(),
                        outFiles = entries,
                        totalCounts = counts
                    )
                }
                entries.sortByDescending { it.lastModified }

                val filesArray = JSArray()
                for (entry in entries) {
                    filesArray.put(entry.toJSObject())
                }
                call.resolve(JSObject().apply {
                    put("folderPath", mirvaDir.absolutePath)
                    put("totalFiles", entries.size)
                    put("counts", mapToJSObject(counts))
                    put("files", filesArray)
                })
            } catch (e: Exception) {
                call.reject("Failed to list MIRVA downloads: ${e.message}", e)
            }
        }
    }

    /**
     * Writes studio outputs (split, merge, crop, lock, converted files, scanned PDFs)
     * into /storage/emulated/0/Download/MIRVA/AhmedsPaper/<subFolder> and triggers MediaScanner.
     */
    @PluginMethod
    fun saveOutputDocument(call: PluginCall) {
        val sourcePayload = call.getString("base64OrTempPath")
            ?: call.getString("tempPath")
            ?: call.getString("base64")
            ?: call.getString("data")
        val rawFileName = call.getString("fileName")
        val rawSubFolder = call.getString("subFolder") ?: ""

        if (sourcePayload.isNullOrBlank()) {
            call.reject("Missing base64OrTempPath payload")
            return
        }
        if (rawFileName.isNullOrBlank()) {
            call.reject("Missing fileName")
            return
        }

        ioExecutor.execute {
            try {
                val downloadsDir =
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val mirvaBaseDir = File(downloadsDir, OUTPUT_RELATIVE_ROOT)
                val cleanSubFolder = sanitizeSubFolder(rawSubFolder)
                val targetDir = if (cleanSubFolder.isNotEmpty()) {
                    File(mirvaBaseDir, cleanSubFolder)
                } else {
                    mirvaBaseDir
                }

                if (!targetDir.exists() && !targetDir.mkdirs()) {
                    throw IllegalStateException("Unable to create output directory: ${targetDir.absolutePath}")
                }

                val safeName = sanitizeFileName(rawFileName)
                val destFile = resolveUniqueFile(targetDir, safeName)

                val normalizedPathCandidate = sourcePayload.removePrefix("file://")
                val sourceFile = File(normalizedPathCandidate)
                if (
                    !sourcePayload.startsWith("data:") &&
                    sourcePayload.length < 4096 &&
                    sourceFile.exists() &&
                    sourceFile.isFile
                ) {
                    FileInputStream(sourceFile).use { input ->
                        FileOutputStream(destFile).use { output ->
                            input.copyTo(output, bufferSize = 64 * 1024)
                        }
                    }
                } else {
                    val pureBase64 = if (sourcePayload.contains(",")) {
                        sourcePayload.substringAfter(",")
                    } else {
                        sourcePayload
                    }
                    val bytes = Base64.decode(pureBase64, Base64.DEFAULT)
                    FileOutputStream(destFile).use { output ->
                        output.write(bytes)
                        output.flush()
                    }
                }

                val mimeType = mimeTypeFromExtension(destFile.extension.lowercase(Locale.ROOT))
                MediaScannerConnection.scanFile(
                    context,
                    arrayOf(destFile.absolutePath),
                    arrayOf(mimeType),
                    null
                )

                val result = JSObject().apply {
                    put("path", destFile.absolutePath)
                    put("webUrl", toCapacitorWebUrl(destFile))
                    put("name", destFile.name)
                    put("mimeType", mimeType)
                    put("size", destFile.length())
                    put("folder", targetDir.absolutePath)
                }
                call.resolve(result)
            } catch (e: Exception) {
                call.reject("Failed to save output document: ${e.message}", e)
            }
        }
    }

    /**
     * Renames a real device document on shared storage and notifies MediaScanner.
     */
    @PluginMethod
    fun renameNativeFile(call: PluginCall) {
        val rawPath = call.getString("path")
        val rawNewName = call.getString("newName")
        if (rawPath.isNullOrBlank() || rawNewName.isNullOrBlank()) {
            call.reject("Missing path or newName")
            return
        }

        ioExecutor.execute {
            try {
                val srcFile = File(rawPath.removePrefix("file://"))
                if (!srcFile.exists() || !srcFile.isFile) {
                    call.reject("File not found: $rawPath")
                    return@execute
                }
                val parent = srcFile.parentFile ?: throw IllegalStateException("Missing parent directory")
                val origExt = srcFile.extension.lowercase(Locale.ROOT)
                val safeNew = ensureExtension(sanitizeFileName(rawNewName), origExt)
                val destFile = resolveUniqueFile(parent, safeNew)
                val renamed = srcFile.renameTo(destFile)
                if (!renamed) {
                    call.reject("Unable to rename file")
                    return@execute
                }
                val mime = mimeTypeFromExtension(destFile.extension.lowercase(Locale.ROOT))
                MediaScannerConnection.scanFile(
                    context,
                    arrayOf(srcFile.absolutePath, destFile.absolutePath),
                    arrayOf(mime, mime),
                    null
                )
                call.resolve(JSObject().apply {
                    put("renamed", true)
                    put("path", destFile.absolutePath)
                    put("webUrl", toCapacitorWebUrl(destFile))
                    put("name", destFile.name)
                })
            } catch (e: Exception) {
                call.reject("Failed to rename file: ${e.message}", e)
            }
        }
    }

    /**
     * Deletes a real device document on shared storage and updates MediaScanner.
     */
    @PluginMethod
    fun deleteNativeFile(call: PluginCall) {
        val rawPath = call.getString("path")
        if (rawPath.isNullOrBlank()) {
            call.reject("Missing path")
            return
        }

        ioExecutor.execute {
            try {
                val target = File(rawPath.removePrefix("file://"))
                val deleted = if (target.exists() && target.isFile) target.delete() else false
                if (deleted) {
                    MediaScannerConnection.scanFile(context, arrayOf(target.absolutePath), null, null)
                }
                call.resolve(JSObject().apply {
                    put("deleted", deleted)
                    put("path", target.absolutePath)
                })
            } catch (e: Exception) {
                call.reject("Failed to delete file: ${e.message}", e)
            }
        }
    }

    /**
     * Shares a local document using Android FileProvider and system share sheet.
     */
    @PluginMethod
    fun shareFile(call: PluginCall) {
        val rawPath = call.getString("path")
        if (rawPath.isNullOrBlank()) {
            call.reject("Missing path")
            return
        }
        val requestedMime = call.getString("mimeType")
        val chooserTitle = call.getString("title") ?: "Share Document"

        ioExecutor.execute {
            try {
                val inputFile = File(rawPath.removePrefix("file://"))
                if (!inputFile.exists() || !inputFile.isFile) {
                    call.reject("File not found: $rawPath")
                    return@execute
                }

                val mimeType = if (!requestedMime.isNullOrBlank()) {
                    requestedMime
                } else {
                    mimeTypeFromExtension(inputFile.extension.lowercase(Locale.ROOT))
                }

                val authority = "${context.packageName}.fileprovider"
                val contentUri = try {
                    FileProvider.getUriForFile(context, authority, inputFile)
                } catch (_: IllegalArgumentException) {
                    val shareCacheDir = File(context.cacheDir, "shared_out").apply { mkdirs() }
                    val staged = File(shareCacheDir, sanitizeFileName(inputFile.name))
                    inputFile.copyTo(staged, overwrite = true)
                    FileProvider.getUriForFile(context, authority, staged)
                }

                val shareIntent = Intent(Intent.ACTION_SEND).apply {
                    type = mimeType
                    putExtra(Intent.EXTRA_STREAM, contentUri)
                    putExtra(Intent.EXTRA_SUBJECT, inputFile.name)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                val chooser = Intent.createChooser(shareIntent, chooserTitle).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }

                activity.runOnUiThread {
                    try {
                        activity.startActivity(chooser)
                        val result = JSObject().apply {
                            put("shared", true)
                            put("path", inputFile.absolutePath)
                            put("mimeType", mimeType)
                        }
                        call.resolve(result)
                    } catch (uiEx: Exception) {
                        call.reject("Failed to launch share sheet: ${uiEx.message}", uiEx)
                    }
                }
            } catch (e: Exception) {
                call.reject("Failed to share file: ${e.message}", e)
            }
        }
    }

    /**
     * Downloads an APK release from the central Ahmed313paper/project updater into cache/updates/
     * and launches the Android package installer via FileProvider.
     */
    @PluginMethod
    fun downloadAndInstallApk(call: PluginCall) {
        val urlString = call.getString("url")?.trim()
        val version = call.getString("version")?.trim().orEmpty().ifEmpty { "latest" }

        if (urlString.isNullOrBlank() || (!urlString.startsWith("https://") && !urlString.startsWith("http://"))) {
            call.reject("Invalid APK download URL")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            activity.runOnUiThread {
                try {
                    val settingsIntent = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:${context.packageName}")
                    ).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    activity.startActivity(settingsIntent)
                    val res = JSObject().apply {
                        put("started", false)
                        put("needsInstallPermission", true)
                        put("version", version)
                    }
                    call.resolve(res)
                } catch (e: Exception) {
                    call.reject("Install unknown apps permission required: ${e.message}", e)
                }
            }
            return
        }

        ioExecutor.execute {
            try {
                val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
                val safeVersion = version.replace(Regex("[^a-zA-Z0-9._-]"), "_")
                val apkFile = File(updatesDir, "AhmedPaper-v$safeVersion.apk")

                downloadUrlWithRedirects(urlString, apkFile)

                if (!apkFile.exists() || apkFile.length() < 1024 || !isZipMagic(apkFile)) {
                    apkFile.delete()
                    call.reject("Downloaded file is not a valid APK archive")
                    return@execute
                }

                val authority = "${context.packageName}.fileprovider"
                val apkUri = FileProvider.getUriForFile(context, authority, apkFile)
                val installIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(apkUri, "application/vnd.android.package-archive")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }

                activity.runOnUiThread {
                    try {
                        activity.startActivity(installIntent)
                        val res = JSObject().apply {
                            put("started", true)
                            put("needsInstallPermission", false)
                            put("path", apkFile.absolutePath)
                            put("version", version)
                            put("size", apkFile.length())
                        }
                        call.resolve(res)
                    } catch (e: Exception) {
                        call.reject("Failed to launch APK installer: ${e.message}", e)
                    }
                }
            } catch (e: Exception) {
                call.reject("APK download failed: ${e.message}", e)
            }
        }
    }

    /**
     * Emits strictly a single 18ms one-shot haptic pulse guarded by an atomic 350ms cooldown.
     */
    @PluginMethod
    fun vibrateOnce(call: PluginCall) {
        val now = SystemClock.elapsedRealtime()
        val previous = lastVibrateElapsedMs.get()
        if (now - previous < VIBRATE_COOLDOWN_MS) {
            val res = JSObject().apply {
                put("vibrated", false)
                put("throttled", true)
            }
            call.resolve(res)
            return
        }
        if (!lastVibrateElapsedMs.compareAndSet(previous, now)) {
            val res = JSObject().apply {
                put("vibrated", false)
                put("throttled", true)
            }
            call.resolve(res)
            return
        }

        try {
            val vibrator = getSystemVibrator()
            if (vibrator != null && vibrator.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val effect = VibrationEffect.createOneShot(
                        VIBRATE_DURATION_MS,
                        VibrationEffect.DEFAULT_AMPLITUDE
                    )
                    vibrator.vibrate(effect)
                } else {
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(VIBRATE_DURATION_MS)
                }
                val res = JSObject().apply {
                    put("vibrated", true)
                    put("throttled", false)
                    put("durationMs", VIBRATE_DURATION_MS)
                }
                call.resolve(res)
            } else {
                val res = JSObject().apply {
                    put("vibrated", false)
                    put("throttled", false)
                }
                call.resolve(res)
            }
        } catch (e: Exception) {
            val res = JSObject().apply {
                put("vibrated", false)
                put("error", e.message)
            }
            call.resolve(res)
        }
    }

    /**
     * Renders cover thumbnail (page 0) of a local PDF file using native Android PdfRenderer
     * on the IO executor, caches it as WebP under cacheDir/thumbnails/<sha256>.webp,
     * and returns { thumbnailUrl, path, cached }.
     */
    @PluginMethod
    fun renderPdfThumbnail(call: PluginCall) {
        val rawPath = call.getString("path")?.trim()
        if (rawPath.isNullOrBlank()) {
            call.reject("Missing PDF file path")
            return
        }
        val requestedWidth = (call.getInt("width") ?: 240).coerceIn(80, 720)

        ioExecutor.execute {
            try {
                val cleanPath = rawPath.removePrefix("file://")
                val pdfFile = File(cleanPath)
                if (!pdfFile.exists() || !pdfFile.isFile || !pdfFile.canRead()) {
                    call.reject("PDF file not readable: $cleanPath")
                    return@execute
                }

                val thumbsDir = File(context.cacheDir, "thumbnails").apply { mkdirs() }
                val cacheKey = sha256Hex("${pdfFile.absolutePath}:${pdfFile.lastModified()}:${pdfFile.length()}:$requestedWidth")
                val cachedFile = File(thumbsDir, "$cacheKey.webp")

                if (cachedFile.exists() && cachedFile.length() > 0L) {
                    call.resolve(JSObject().apply {
                        put("thumbnailUrl", toCapacitorWebUrl(cachedFile))
                        put("path", cachedFile.absolutePath)
                        put("cached", true)
                    })
                    return@execute
                }

                val tempFile = File(thumbsDir, "$cacheKey.tmp")
                var bitmap: Bitmap? = null
                try {
                    ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY).use { pfd ->
                        PdfRenderer(pfd).use { renderer ->
                            if (renderer.pageCount <= 0) {
                                call.reject("PDF has no renderable pages")
                                return@execute
                            }
                            renderer.openPage(0).use { page ->
                                val srcW = maxOf(1, page.width)
                                val srcH = maxOf(1, page.height)
                                val targetH = maxOf(
                                    1,
                                    ((requestedWidth.toFloat() * srcH.toFloat()) / srcW.toFloat()).roundToInt()
                                ).coerceAtMost(requestedWidth * 3)

                                val bmp = Bitmap.createBitmap(requestedWidth, targetH, Bitmap.Config.ARGB_8888)
                                bitmap = bmp
                                val canvas = Canvas(bmp)
                                canvas.drawColor(Color.WHITE)
                                page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                                val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                                    Bitmap.CompressFormat.WEBP_LOSSY
                                } else {
                                    @Suppress("DEPRECATION")
                                    Bitmap.CompressFormat.WEBP
                                }
                                FileOutputStream(tempFile).use { out ->
                                    bmp.compress(format, 80, out)
                                    out.flush()
                                }
                            }
                        }
                    }

                    if (tempFile.exists() && tempFile.length() > 0L) {
                        if (!tempFile.renameTo(cachedFile)) {
                            tempFile.copyTo(cachedFile, overwrite = true)
                            tempFile.delete()
                        }
                    } else {
                        tempFile.delete()
                        call.reject("Failed to compress PDF thumbnail")
                        return@execute
                    }
                } finally {
                    try {
                        bitmap?.recycle()
                    } catch (_: Exception) {
                        // ignore
                    }
                    if (tempFile.exists()) {
                        tempFile.delete()
                    }
                }

                call.resolve(JSObject().apply {
                    put("thumbnailUrl", toCapacitorWebUrl(cachedFile))
                    put("path", cachedFile.absolutePath)
                    put("cached", false)
                })
            } catch (e: Exception) {
                call.reject("PdfRenderer thumbnail failed: ${e.message}", e)
            }
        }
    }

    private fun getOrOpenNativePdfSession(pdfFile: File): NativePdfSession {
        val canonical = try {
            pdfFile.canonicalPath
        } catch (_: Exception) {
            pdfFile.absolutePath
        }
        val mtime = pdfFile.lastModified()
        val len = pdfFile.length()

        synchronized(pdfSessionLock) {
            val current = activePdfSession
            if (current != null &&
                current.canonicalPath == canonical &&
                current.lastModified == mtime &&
                current.length == len
            ) {
                return current
            }
            // Close previous document session before opening a new one
            current?.closeQuietly()
            activePdfSession = null

            val pfd = ParcelFileDescriptor.open(pdfFile, ParcelFileDescriptor.MODE_READ_ONLY)
            val renderer = try {
                PdfRenderer(pfd)
            } catch (e: Exception) {
                try {
                    pfd.close()
                } catch (_: Exception) {
                    // ignore
                }
                throw e
            }
            val fileHash = sha256Hex("$canonical:$mtime:$len").take(20)
            val created = NativePdfSession(
                canonicalPath = canonical,
                lastModified = mtime,
                length = len,
                fileHash = fileHash,
                pfd = pfd,
                renderer = renderer,
                pageCount = renderer.pageCount
            )
            activePdfSession = created
            return created
        }
    }

    private fun prunePdfPagesCacheIfNeeded(pagesDir: File) {
        try {
            val files = pagesDir.listFiles() ?: return
            if (files.size <= 180) return
            files.sortBy { it.lastModified() }
            val toDelete = files.size - 120
            for (i in 0 until toDelete) {
                try {
                    files[i].delete()
                } catch (_: Exception) {
                    // ignore
                }
            }
        } catch (_: Exception) {
            // ignore
        }
    }

    /**
     * Native C++ PDFium page rasterizer via Android PdfRenderer with persistent session reuse
     * and deterministic WebP disk caching (`cacheDir/pdf_pages/<fileHash>_p<pageIndex>_w<width>.webp`).
     */
    @PluginMethod
    fun renderPdfPageNative(call: PluginCall) {
        val rawPath = call.getString("path")?.trim()
        if (rawPath.isNullOrBlank()) {
            call.reject("Missing PDF file path")
            return
        }
        val pageIndex = call.getInt("pageIndex") ?: 0
        if (pageIndex < 0) {
            call.reject("Invalid pageIndex: $pageIndex")
            return
        }
        val requestedWidth = (call.getInt("width") ?: 1080).coerceIn(120, 3600)
        val defaultQuality = if (requestedWidth <= 320) 60 else 85
        val quality = (call.getInt("quality") ?: defaultQuality).coerceIn(30, 95)

        pdfRenderExecutor.execute {
            try {
                val cleanPath = rawPath.removePrefix("file://")
                val pdfFile = File(cleanPath)
                if (!pdfFile.exists() || !pdfFile.isFile || !pdfFile.canRead()) {
                    call.reject("PDF file not readable: $cleanPath")
                    return@execute
                }

                val canonical = try {
                    pdfFile.canonicalPath
                } catch (_: Exception) {
                    pdfFile.absolutePath
                }
                val fileHash = sha256Hex("$canonical:${pdfFile.lastModified()}:${pdfFile.length()}").take(20)
                val pagesDir = File(context.cacheDir, "pdf_pages").apply { mkdirs() }
                val cachedFile = File(pagesDir, "${fileHash}_p${pageIndex}_w${requestedWidth}.webp")

                // Instant lock-free disk cache hit
                if (cachedFile.exists() && cachedFile.length() > 0L) {
                    cachedFile.setLastModified(System.currentTimeMillis())
                    call.resolve(JSObject().apply {
                        put("pageUrl", toCapacitorWebUrl(cachedFile))
                        put("path", cachedFile.absolutePath)
                        put("cached", true)
                        put("width", requestedWidth)
                    })
                    return@execute
                }

                val session = getOrOpenNativePdfSession(pdfFile)
                if (pageIndex >= session.pageCount) {
                    call.reject("Page index $pageIndex out of range (${session.pageCount})")
                    return@execute
                }

                var renderedHeight = 0
                val tempFile = File(pagesDir, "${fileHash}_p${pageIndex}_w${requestedWidth}_${System.nanoTime()}.tmp")
                var bitmap: Bitmap? = null

                synchronized(session.renderLock) {
                    // Double-check cache hit after acquiring lock
                    if (cachedFile.exists() && cachedFile.length() > 0L) {
                        call.resolve(JSObject().apply {
                            put("pageUrl", toCapacitorWebUrl(cachedFile))
                            put("path", cachedFile.absolutePath)
                            put("cached", true)
                            put("width", requestedWidth)
                            put("pageCount", session.pageCount)
                        })
                        return@execute
                    }

                    try {
                        session.renderer.openPage(pageIndex).use { page ->
                            val srcW = maxOf(1, page.width)
                            val srcH = maxOf(1, page.height)
                            val targetH = maxOf(
                                1,
                                ((requestedWidth.toFloat() * srcH.toFloat()) / srcW.toFloat()).roundToInt()
                            ).coerceAtMost(requestedWidth * 3)
                            renderedHeight = targetH

                            val bmp = Bitmap.createBitmap(requestedWidth, targetH, Bitmap.Config.ARGB_8888)
                            bitmap = bmp
                            val canvas = Canvas(bmp)
                            canvas.drawColor(Color.WHITE)
                            page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                            val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                                Bitmap.CompressFormat.WEBP_LOSSY
                            } else {
                                @Suppress("DEPRECATION")
                                Bitmap.CompressFormat.WEBP
                            }
                            FileOutputStream(tempFile).use { out ->
                                bmp.compress(format, quality, out)
                                out.flush()
                            }
                        }

                        if (tempFile.exists() && tempFile.length() > 0L) {
                            if (!tempFile.renameTo(cachedFile)) {
                                tempFile.copyTo(cachedFile, overwrite = true)
                                tempFile.delete()
                            }
                        } else {
                            tempFile.delete()
                            call.reject("Failed to compress rendered PDF page")
                            return@execute
                        }
                    } finally {
                        try {
                            bitmap?.recycle()
                        } catch (_: Exception) {
                            // ignore
                        }
                        if (tempFile.exists()) {
                            tempFile.delete()
                        }
                    }
                }

                prunePdfPagesCacheIfNeeded(pagesDir)

                call.resolve(JSObject().apply {
                    put("pageUrl", toCapacitorWebUrl(cachedFile))
                    put("path", cachedFile.absolutePath)
                    put("cached", false)
                    put("width", requestedWidth)
                    put("height", renderedHeight)
                    put("pageCount", session.pageCount)
                })
            } catch (e: SecurityException) {
                call.reject("PDF_ENCRYPTED: ${e.message}", e)
            } catch (e: Exception) {
                call.reject("Native PDF page render failed: ${e.message}", e)
            }
        }
    }

    /**
     * Cleanly closes the active native PdfRenderer & ParcelFileDescriptor session when closing a PDF.
     */
    @PluginMethod
    fun closePdfNativeSession(call: PluginCall) {
        pdfRenderExecutor.execute {
            try {
                synchronized(pdfSessionLock) {
                    activePdfSession?.closeQuietly()
                    activePdfSession = null
                }
                call.resolve(JSObject().apply {
                    put("closed", true)
                })
            } catch (e: Exception) {
                call.resolve(JSObject().apply {
                    put("closed", false)
                    put("error", e.message)
                })
            }
        }
    }

    /**
     * Checks/requests CAMERA permission at runtime and launches Android's native camera intent
     * (MediaStore.ACTION_IMAGE_CAPTURE writing to a FileProvider URI in cacheDir/scanner/),
     * returning { captured, path, webUrl, name, size } on completion.
     */
    @PluginMethod
    fun captureScannerPhoto(call: PluginCall) {
        val hasCamera = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasCamera) {
            requestPermissionForAlias("camera", call, "cameraPermissionCallback")
            return
        }
        launchCameraCaptureIntent(call)
    }

    @PermissionCallback
    private fun cameraPermissionCallback(call: PluginCall) {
        val granted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.CAMERA
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            call.reject("Camera permission denied")
            return
        }
        launchCameraCaptureIntent(call)
    }

    private fun launchCameraCaptureIntent(call: PluginCall) {
        try {
            val scannerDir = File(context.cacheDir, "scanner").apply { mkdirs() }
            val photoFile = File(scannerDir, "scan_${System.currentTimeMillis()}.jpg")
            pendingCameraOutputFile = photoFile

            val authority = "${context.packageName}.fileprovider"
            val outputUri = FileProvider.getUriForFile(context, authority, photoFile)

            val cameraIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, outputUri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivityForResult(call, cameraIntent, "cameraCaptureCallback")
        } catch (e: Exception) {
            pendingCameraOutputFile = null
            call.reject("Failed to launch native camera: ${e.message}", e)
        }
    }

    @ActivityCallback
    private fun cameraCaptureCallback(call: PluginCall?, result: ActivityResult) {
        val file = pendingCameraOutputFile
        pendingCameraOutputFile = null
        if (call == null) return

        if (result.resultCode == Activity.RESULT_OK && file != null && file.exists() && file.length() > 0L) {
            call.resolve(JSObject().apply {
                put("captured", true)
                put("cancelled", false)
                put("path", file.absolutePath)
                put("webUrl", toCapacitorWebUrl(file))
                put("name", file.name)
                put("size", file.length())
            })
        } else {
            try {
                if (file != null && file.exists() && file.length() == 0L) {
                    file.delete()
                }
            } catch (_: Exception) {
                // ignore
            }
            call.resolve(JSObject().apply {
                put("captured", false)
                put("cancelled", true)
            })
        }
    }

    /**
     * Clears cached PDF WebP cover thumbnails under cacheDir/thumbnails/.
     */
    @PluginMethod
    fun clearThumbnailCache(call: PluginCall) {
        ioExecutor.execute {
            try {
                val thumbsDir = File(context.cacheDir, "thumbnails")
                var deletedCount = 0
                if (thumbsDir.exists() && thumbsDir.isDirectory) {
                    thumbsDir.listFiles()?.forEach { f ->
                        if (f.isFile && f.delete()) {
                            deletedCount++
                        }
                    }
                }
                call.resolve(JSObject().apply {
                    put("cleared", true)
                    put("deletedCount", deletedCount)
                })
            } catch (e: Exception) {
                call.reject("Failed to clear thumbnail cache: ${e.message}", e)
            }
        }
    }

    /**
     * Cleanly exits or minimizes the native Android activity after JS confirms back-to-exit.
     */
    @PluginMethod
    fun exitApp(call: PluginCall) {
        activity.runOnUiThread {
            activity.moveTaskToBack(true)
            call.resolve(JSObject().apply { put("exited", true) })
        }
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    private fun resolvePendingItem(item: PendingIntentItem): ResolvedIncomingPayload {
        val copied = copyIncomingUriToCache(item.uri, item.declaredMimeType)
        val meta = detectDocumentMeta(copied, copied.name, item.declaredMimeType)
        return ResolvedIncomingPayload(
            docId = item.docId,
            file = copied,
            webUrl = toCapacitorWebUrl(copied),
            mimeType = meta.mimeType,
            size = copied.length()
        )
    }

    private fun copyIncomingUriToCache(uri: Uri, declaredMime: String?): File {
        val resolver = context.contentResolver
        val rawDisplayName = queryDisplayName(uri) ?: fallbackNameFromUri(uri)
        val cacheDir = File(context.cacheDir, "incoming_docs").apply { mkdirs() }

        val tempFile = File(cacheDir, "incoming_${System.currentTimeMillis()}_${System.nanoTime()}.tmp")
        val inputStream = if (uri.scheme == "file" && !uri.path.isNullOrBlank()) {
            FileInputStream(File(uri.path!!))
        } else {
            resolver.openInputStream(uri)
                ?: throw IllegalStateException("Cannot open input stream for URI: $uri")
        }

        inputStream.use { input ->
            FileOutputStream(tempFile).use { output ->
                input.copyTo(output, bufferSize = 64 * 1024)
                output.flush()
            }
        }

        val resolvedMeta = detectDocumentMeta(tempFile, rawDisplayName, declaredMime)
        val sanitizedBase = sanitizeFileName(rawDisplayName)
        val finalName = ensureExtension(sanitizedBase, resolvedMeta.extension)
        val finalFile = resolveUniqueFile(cacheDir, finalName)

        if (!tempFile.renameTo(finalFile)) {
            tempFile.copyTo(finalFile, overwrite = true)
            tempFile.delete()
        }
        return finalFile
    }

    private fun detectDocumentMeta(file: File, fileName: String, declaredMime: String?): ResolvedDocMeta {
        val header = ByteArray(1024)
        val bytesRead = try {
            FileInputStream(file).use { it.read(header) }
        } catch (_: Exception) {
            0
        }

        // 1) PDF magic bytes (%PDF-) within first 1024 bytes
        if (containsPdfMagic(header, bytesRead)) {
            return ResolvedDocMeta("application/pdf", "pdf")
        }

        // 2) ZIP / OOXML magic bytes (PK..) -> inspect entries for DOCX vs PPTX
        if (bytesRead >= 4 && header[0] == 0x50.toByte() && header[1] == 0x4B.toByte()) {
            val ooxml = inspectOoxmlZip(file)
            if (ooxml != null) {
                return ooxml
            }
        }

        // 3) Legacy OLE2 Compound Document (.doc / .ppt)
        if (
            bytesRead >= 8 &&
            header[0] == 0xD0.toByte() && header[1] == 0xCF.toByte() &&
            header[2] == 0x11.toByte() && header[3] == 0xE0.toByte()
        ) {
            val lowerName = fileName.lowercase(Locale.ROOT)
            val lowerMime = declaredMime.orEmpty().lowercase(Locale.ROOT)
            return if (lowerName.endsWith(".ppt") || lowerMime.contains("powerpoint")) {
                ResolvedDocMeta("application/vnd.ms-powerpoint", "ppt")
            } else {
                ResolvedDocMeta("application/msword", "doc")
            }
        }

        // 4) Image magic bytes (JPEG / PNG / WebP)
        if (bytesRead >= 3 && header[0] == 0xFF.toByte() && header[1] == 0xD8.toByte() && header[2] == 0xFF.toByte()) {
            return ResolvedDocMeta("image/jpeg", "jpg")
        }
        if (
            bytesRead >= 8 &&
            header[0] == 0x89.toByte() && header[1] == 0x50.toByte() &&
            header[2] == 0x4E.toByte() && header[3] == 0x47.toByte()
        ) {
            return ResolvedDocMeta("image/png", "png")
        }
        if (
            bytesRead >= 12 &&
            header[0] == 0x52.toByte() && header[1] == 0x49.toByte() &&
            header[2] == 0x46.toByte() && header[3] == 0x46.toByte() &&
            header[8] == 0x57.toByte() && header[9] == 0x45.toByte() &&
            header[10] == 0x42.toByte() && header[11] == 0x50.toByte()
        ) {
            return ResolvedDocMeta("image/webp", "webp")
        }

        // 5) Fallback to filename extension or declared MIME
        val ext = fileName.substringAfterLast('.', "").lowercase(Locale.ROOT)
        if (ext.isNotEmpty() && ext.length <= 6) {
            return ResolvedDocMeta(mimeTypeFromExtension(ext), ext)
        }
        if (!declaredMime.isNullOrBlank()) {
            val mappedExt = MimeTypeMap.getSingleton().getExtensionFromMimeType(declaredMime) ?: "bin"
            return ResolvedDocMeta(declaredMime, mappedExt)
        }
        return ResolvedDocMeta("application/octet-stream", "bin")
    }

    private fun containsPdfMagic(bytes: ByteArray, length: Int): Boolean {
        if (length < 5) return false
        val limit = minOf(length - 5, 1019)
        for (i in 0..limit) {
            if (
                bytes[i] == 0x25.toByte() && // %
                bytes[i + 1] == 0x50.toByte() && // P
                bytes[i + 2] == 0x44.toByte() && // D
                bytes[i + 3] == 0x46.toByte() && // F
                bytes[i + 4] == 0x2D.toByte() // -
            ) {
                return true
            }
        }
        return false
    }

    private fun inspectOoxmlZip(file: File): ResolvedDocMeta? {
        return try {
            ZipFile(file).use { zip ->
                when {
                    zip.getEntry("word/document.xml") != null -> ResolvedDocMeta(
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        "docx"
                    )
                    zip.getEntry("ppt/presentation.xml") != null -> ResolvedDocMeta(
                        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                        "pptx"
                    )
                    else -> null
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun isZipMagic(file: File): Boolean {
        return try {
            FileInputStream(file).use { input ->
                val sig = ByteArray(2)
                input.read(sig) == 2 && sig[0] == 0x50.toByte() && sig[1] == 0x4B.toByte()
            }
        } catch (_: Exception) {
            false
        }
    }

    private fun scanDirectoryRecursive(
        dir: File,
        rootPath: String,
        depth: Int,
        visitedDirs: MutableSet<String>,
        outFiles: MutableList<ScannedFileEntry>,
        totalCounts: MutableMap<String, Int>
    ) {
        if (depth > MAX_SCAN_DEPTH) return
        val canonical = try {
            dir.canonicalPath
        } catch (_: Exception) {
            dir.absolutePath
        }
        if (!visitedDirs.add(canonical)) return

        val children = dir.listFiles() ?: return
        for (child in children) {
            val name = child.name
            if (name.startsWith(".")) continue

            if (child.isDirectory) {
                val lowerName = name.lowercase(Locale.ROOT)
                if (lowerName in EXCLUDED_DIR_NAMES) continue

                val relPath = child.absolutePath.removePrefix(rootPath).trimStart('/')
                val lowerRel = relPath.lowercase(Locale.ROOT)
                if (
                    lowerRel == "android/data" ||
                    lowerRel.startsWith("android/data/") ||
                    lowerRel == "android/obb" ||
                    lowerRel.startsWith("android/obb/")
                ) {
                    continue
                }

                scanDirectoryRecursive(
                    dir = child,
                    rootPath = rootPath,
                    depth = depth + 1,
                    visitedDirs = visitedDirs,
                    outFiles = outFiles,
                    totalCounts = totalCounts
                )
            } else if (child.isFile && child.length() > 0L) {
                val ext = child.extension.lowercase(Locale.ROOT)
                if (ext !in SUPPORTED_EXTENSIONS) continue

                val parentFile = child.parentFile
                val folderPath = parentFile?.absolutePath ?: rootPath
                val relativeFolder = folderPath
                    .removePrefix(rootPath)
                    .trimStart('/')
                    .ifEmpty { "Internal Storage" }
                val folderName = if (folderPath == rootPath) {
                    "Internal Storage"
                } else {
                    parentFile?.name ?: "Internal Storage"
                }

                totalCounts[ext] = (totalCounts[ext] ?: 0) + 1
                outFiles.add(
                    ScannedFileEntry(
                        name = name,
                        path = child.absolutePath,
                        webUrl = toCapacitorWebUrl(child),
                        extension = ext,
                        mimeType = mimeTypeFromExtension(ext),
                        size = child.length(),
                        lastModified = child.lastModified(),
                        folderName = folderName,
                        folderPath = folderPath,
                        relativeFolder = relativeFolder
                    )
                )
            }
        }
    }

    private fun downloadUrlWithRedirects(initialUrl: String, destFile: File) {
        var currentUrl = initialUrl
        var redirects = 0

        while (redirects <= MAX_REDIRECTS) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 60_000
                requestMethod = "GET"
                setRequestProperty("User-Agent", "AhmedsPaper/4.0.0 (Android; MIRVA)")
            }

            try {
                val code = conn.responseCode
                if (code in listOf(301, 302, 303, 307, 308)) {
                    val location = conn.getHeaderField("Location")
                        ?: throw IllegalStateException("Redirect missing Location header")
                    currentUrl = URL(URL(currentUrl), location).toString()
                    redirects++
                    continue
                }
                if (code !in 200..299) {
                    throw IllegalStateException("HTTP error $code downloading APK")
                }

                val totalBytes = conn.getHeaderField("Content-Length")?.toLongOrNull() ?: -1L
                var downloadedBytes = 0L
                var lastProgressEmit = 0L

                BufferedInputStream(conn.inputStream).use { input ->
                    FileOutputStream(destFile).use { output ->
                        val buffer = ByteArray(32 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read == -1) break
                            output.write(buffer, 0, read)
                            downloadedBytes += read

                            val now = SystemClock.elapsedRealtime()
                            if (now - lastProgressEmit >= 200L) {
                                lastProgressEmit = now
                                val progress = if (totalBytes > 0L) {
                                    ((downloadedBytes * 100L) / totalBytes).toInt().coerceIn(0, 100)
                                } else {
                                    -1
                                }
                                notifyListeners(
                                    "apkDownloadProgress",
                                    JSObject().apply {
                                        put("downloadedBytes", downloadedBytes)
                                        put("totalBytes", totalBytes)
                                        put("progress", progress)
                                    }
                                )
                            }
                        }
                        output.flush()
                    }
                }
                return
            } finally {
                conn.disconnect()
            }
        }
        throw IllegalStateException("Too many redirects while downloading APK")
    }

    private fun queryDisplayName(uri: Uri): String? {
        if (uri.scheme != "content") return null
        return try {
            context.contentResolver.query(
                uri,
                arrayOf(OpenableColumns.DISPLAY_NAME),
                null,
                null,
                null
            )?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0) cursor.getString(idx) else null
                } else {
                    null
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun fallbackNameFromUri(uri: Uri): String {
        val segment = uri.lastPathSegment?.substringAfterLast('/')?.trim()
        return if (!segment.isNullOrBlank()) segment else "shared_document"
    }

    private fun sanitizeFileName(raw: String): String {
        val cleaned = raw
            .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")
            .trim()
            .trimStart('.')
        return if (cleaned.isEmpty()) "document" else cleaned
    }

    private fun sanitizeSubFolder(raw: String): String {
        return raw
            .replace('\\', '/')
            .split('/')
            .map { it.trim() }
            .filter { it.isNotEmpty() && it != "." && it != ".." }
            .joinToString("/") { sanitizeFileName(it) }
    }

    private fun ensureExtension(fileName: String, ext: String): String {
        if (ext.isBlank() || ext == "bin") return fileName
        return if (fileName.lowercase(Locale.ROOT).endsWith(".$ext")) {
            fileName
        } else {
            val dotIdx = fileName.lastIndexOf('.')
            val base = if (dotIdx > 0 && fileName.length - dotIdx <= 6) {
                fileName.substring(0, dotIdx)
            } else {
                fileName
            }
            "$base.$ext"
        }
    }

    private fun resolveUniqueFile(dir: File, fileName: String): File {
        var candidate = File(dir, fileName)
        if (!candidate.exists()) return candidate

        val dotIdx = fileName.lastIndexOf('.')
        val base = if (dotIdx > 0) fileName.substring(0, dotIdx) else fileName
        val ext = if (dotIdx > 0) fileName.substring(dotIdx) else ""
        var counter = 1
        while (candidate.exists()) {
            candidate = File(dir, "${base}_$counter$ext")
            counter++
        }
        return candidate
    }

    private fun sha256Hex(input: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
        val sb = StringBuilder(digest.size * 2)
        for (b in digest) {
            sb.append(String.format(Locale.ROOT, "%02x", b))
        }
        return sb.toString()
    }

    /**
     * Shows or hides Android system Status Bar (time/battery) and bottom Navigation/Gesture Bar
     * cleanly on the UI thread for true 2-stage edge-to-edge full-screen reading.
     */
    @PluginMethod
    fun setSystemBarsVisible(call: PluginCall) {
        val visible = call.getBoolean("visible", true) ?: true
        val act = activity
        if (act == null || act.isFinishing) {
            call.resolve(JSObject().apply { put("visible", visible) })
            return
        }
        act.runOnUiThread {
            try {
                val window = act.window
                val controller = WindowCompat.getInsetsController(window, window.decorView)
                if (!visible) {
                    controller.systemBarsBehavior =
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    controller.hide(WindowInsetsCompat.Type.systemBars())
                } else {
                    controller.show(WindowInsetsCompat.Type.systemBars())
                }
            } catch (_: Throwable) {
                // Ignore window controller errors on restricted OEM shells
            }
            call.resolve(JSObject().apply { put("visible", visible) })
        }
    }

    private fun toCapacitorWebUrl(file: File): String {
        val localUrl = bridge?.localUrl ?: "https://localhost"
        val encodedPath = Uri.encode(file.absolutePath, "/")
        return "$localUrl${Bridge.CAPACITOR_FILE_START}$encodedPath"
    }

    private fun hasFullStorageAccess(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.READ_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun getSystemVibrator(): Vibrator? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    private fun mimeTypeFromExtension(ext: String): String {
        return when (ext.lowercase(Locale.ROOT)) {
            "pdf" -> "application/pdf"
            "docx" -> "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            "doc" -> "application/msword"
            "pptx" -> "application/vnd.openxmlformats-officedocument.presentationml.presentation"
            "ppt" -> "application/vnd.ms-powerpoint"
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "webp" -> "image/webp"
            "apk" -> "application/vnd.android.package-archive"
            else -> MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
                ?: "application/octet-stream"
        }
    }

    private fun mapToJSObject(map: Map<String, Int>): JSObject {
        val obj = JSObject()
        for ((k, v) in map) {
            obj.put(k, v)
        }
        return obj
    }

    private fun ScannedFileEntry.toJSObject(): JSObject {
        return JSObject().apply {
            put("name", name)
            put("path", path)
            put("webUrl", webUrl)
            put("extension", extension)
            put("mimeType", mimeType)
            put("size", size)
            put("lastModified", lastModified)
            put("folderName", folderName)
            put("folderPath", folderPath)
            put("relativeFolder", relativeFolder)
        }
    }
}
