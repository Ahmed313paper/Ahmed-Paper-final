import React, { useEffect, useRef, useState } from 'react';
import {
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ShieldCheck,
  Check,
  Download,
  FolderPlus,
  BookOpen,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { UploadZone } from '../UploadZone.jsx';
import { ToolInfoAccordion } from '../ToolInfoAccordion.jsx';
import StickyActionFooter from './StickyActionFooter.jsx';
import { getToolById } from '../../utils/toolsRegistry.js';
import { validateFileSignature } from '../../utils/fileSecurityValidator.js';
import {
  detectPdfEncryption,
  encryptPdfBytes,
  evaluatePasswordStrength,
  unlockPdfBytes,
} from '../../utils/pdfSecurityEngine.js';
import {
  downloadBytesDirect,
  formatFileSize,
  stripPdfExtension,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useI18n } from '../../utils/i18n.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';

export function ProtectUnlockPdfTool({
  incomingFile,
  onConsumeIncoming,
  onSaveToVault,
  onOpenBytesInReader,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const tool = getToolById('protect-pdf');
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const [mode, setMode] = useState('protect'); // 'protect' | 'unlock'
  const [pdfData, setPdfData] = useState(null); // { bytes, name, size, pageCount, isEncrypted }
  const [isLoadingFile, setIsLoadingFile] = useState(false);

  // Protect fields
  const [userPassword, setUserPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [showUserPass, setShowUserPass] = useState(false);
  const [showOwnerPass, setShowOwnerPass] = useState(false);
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(false);
  const [allowModifying, setAllowModifying] = useState(false);

  // Unlock fields
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPass, setShowUnlockPass] = useState(false);
  const [unlockError, setUnlockError] = useState('');

  // Action state
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSavingVault, setIsSavingVault] = useState(false);
  const [savedToVault, setSavedToVault] = useState(false);
  const [output, setOutput] = useState(null); // { mode, bytes, name, pageCount }
  const lastConsumedIncomingIdRef = useRef(null);

  const loadSource = async (source) => {
    if (!source) return;
    setIsLoadingFile(true);
    setOutput(null);
    setUnlockError('');
    setSavedToVault(false);
    try {
      let bytes;
      let name;
      if (source instanceof Uint8Array) {
        bytes = source;
        name = 'document.pdf';
      } else if (source.bytes instanceof Uint8Array || ArrayBuffer.isView(source.bytes)) {
        bytes =
          source.bytes instanceof Uint8Array
            ? source.bytes
            : new Uint8Array(source.bytes.buffer);
        name = source.name || 'document.pdf';
      } else {
        const validation = await validateFileSignature(source, 'pdf');
        if (!validation.valid) {
          onNotify?.(t('securityInvalidPdfToast'), 'error');
          setIsLoadingFile(false);
          return;
        }
        bytes = new Uint8Array(await source.arrayBuffer());
        name = source.name;
      }

      const info = await detectPdfEncryption(bytes);
      setPdfData({
        bytes,
        name,
        size: bytes.byteLength,
        pageCount: info.pageCount,
        isEncrypted: info.isEncrypted,
        requiresUserPassword: info.requiresUserPassword,
      });

      if (info.requiresUserPassword) {
        setMode('unlock');
      }
    } catch {
      setPdfData(null);
      onNotify?.(
        isEn ? 'Could not read this PDF file.' : 'تعذّرت قراءة ملف الـ PDF.',
        'error'
      );
    } finally {
      setIsLoadingFile(false);
    }
  };

  useEffect(() => {
    if (incomingFile && incomingFile.id !== lastConsumedIncomingIdRef.current) {
      lastConsumedIncomingIdRef.current = incomingFile.id;
      if (incomingFile.subTab === 'unlock') setMode('unlock');
      const payload =
        incomingFile.bytes instanceof Uint8Array
          ? { bytes: incomingFile.bytes, name: incomingFile.name }
          : incomingFile.file;
      loadSource(payload).finally(() => onConsumeIncoming?.());
    }
  }, [incomingFile]);

  const strength = evaluatePasswordStrength(userPassword);

  const handleProtect = async (e) => {
    e?.preventDefault?.();
    if (!pdfData || !userPassword.trim() || isProcessing) return;
    setIsProcessing(true);
    setOutput(null);
    setSavedToVault(false);
    try {
      const res = await encryptPdfBytes(pdfData.bytes, {
        userPassword: userPassword.trim(),
        ownerPassword: ownerPassword.trim(),
        allowPrinting,
        allowCopying,
        allowModifying,
      });
      const suffix = isEn ? '_protected' : '_محمي';
      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}${suffix}.pdf`,
        Boolean(settings?.autoSuffixAP)
      );
      setOutput({
        mode: 'protect',
        bytes: res.bytes,
        name: outName,
        pageCount: res.pageCount,
      });
      onLogActivity?.({
        toolId: 'protect-pdf',
        toolName: t('securityProtectTab'),
        fileName: outName,
        details: isEn ? 'Encrypted with password' : 'محمي بكلمة مرور قياسية',
      });
      await saveGeneratedOutput({
        name: outName,
        bytes: res.bytes,
        pageCount: res.pageCount,
        docType: 'pdf',
        sourceTool: 'قفل وفك قفل',
      });
      setSavedToVault(true);
    } catch {
      onNotify?.(
        isEn
          ? 'Could not encrypt this PDF. Make sure it is not already locked.'
          : 'تعذّر تشفير الملف. تأكد أنه غير مقفل بكلمة مرور بالفعل.',
        'error'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUnlock = async (e) => {
    e?.preventDefault?.();
    if (!pdfData || isProcessing) return;
    setIsProcessing(true);
    setUnlockError('');
    setOutput(null);
    setSavedToVault(false);
    try {
      const res = await unlockPdfBytes(pdfData.bytes, unlockPassword);
      const suffix = isEn ? '_unlocked' : '_مفتوح';
      const outName = applyAutoSuffix(
        `${stripPdfExtension(pdfData.name)}${suffix}.pdf`,
        Boolean(settings?.autoSuffixAP)
      );
      setOutput({
        mode: 'unlock',
        bytes: res.bytes,
        name: outName,
        pageCount: res.pageCount,
      });
      onLogActivity?.({
        toolId: 'protect-pdf',
        toolName: t('securityUnlockTab'),
        fileName: outName,
        details: isEn ? 'Unlocked locally' : 'تم فك القفل محلياً',
      });
      await saveGeneratedOutput({
        name: outName,
        bytes: res.bytes,
        pageCount: res.pageCount,
        docType: 'pdf',
        sourceTool: 'قفل وفك قفل',
      });
      setSavedToVault(true);
    } catch (err) {
      if (err?.code === 'WRONG_PASSWORD' || err?.message === 'WRONG_PASSWORD') {
        setUnlockError(t('securityWrongPassword'));
      } else {
        setUnlockError(
          isEn ? 'Could not unlock this PDF file.' : 'تعذّر فك قفل هذا الملف.'
        );
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSaveToVault = async () => {
    if (!output?.bytes || !onSaveToVault || isSavingVault) return;
    setIsSavingVault(true);
    try {
      await onSaveToVault(output.bytes, output.name, {
        pathLabel: "/Ahmed's Paper/Security",
        openInReader: false,
      });
      setSavedToVault(true);
      onNotify?.(t('quickOpenSavedToast'), 'success');
    } finally {
      setIsSavingVault(false);
    }
  };

  const strengthColor =
    strength.level === 'strong'
      ? 'bg-emerald-500'
      : strength.level === 'fair'
        ? 'bg-amber-500'
        : strength.level === 'weak'
          ? 'bg-[#E52521]'
          : 'bg-zinc-300 dark:bg-zinc-700';

  const strengthText =
    strength.level === 'strong'
      ? t('securityStrengthStrong')
      : strength.level === 'fair'
        ? t('securityStrengthFair')
        : strength.level === 'weak'
          ? t('securityStrengthWeak')
          : '';

  return (
    <div className="animate-tab-fade space-y-6 pb-20 lg:pb-0" data-testid="workspace-protect-pdf">
      {/* Mode Segmented Tabs: Protect PDF | Unlock PDF */}
      <div
        role="tablist"
        className="inline-flex items-center gap-1.5 p-1.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] max-w-full"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'protect'}
          data-testid="security-tab-protect"
          onClick={() => {
            setMode('protect');
            setOutput(null);
            setUnlockError('');
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
            mode === 'protect'
              ? 'bg-[#E52521] text-white shadow-sm'
              : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
          }`}
        >
          <Lock className="w-4 h-4 shrink-0" />
          <span>{t('securityProtectTab')}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={mode === 'unlock'}
          data-testid="security-tab-unlock"
          onClick={() => {
            setMode('unlock');
            setOutput(null);
            setUnlockError('');
          }}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-colors ${
            mode === 'unlock'
              ? 'bg-[#E52521] text-white shadow-sm'
              : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white'
          }`}
        >
          <Unlock className="w-4 h-4 shrink-0" />
          <span>{t('securityUnlockTab')}</span>
        </button>
      </div>

      {/* Upload Zone */}
      <UploadZone
        inputId="protect-pdf-input"
        fileInfo={
          pdfData
            ? {
                name: pdfData.name,
                size: pdfData.size,
                pageCount: pdfData.pageCount || undefined,
              }
            : null
        }
        isLoading={isLoadingFile}
        onFilesSelected={(files) => loadSource(files[0])}
        onClear={() => {
          setPdfData(null);
          setOutput(null);
          setUnlockError('');
          setSavedToVault(false);
        }}
        title={mode === 'protect' ? t('securityUploadProtectTitle') : t('securityUploadUnlockTitle')}
        subtitle={t('securityUploadSub')}
      />

      {/* PROTECT FORM */}
      {pdfData && mode === 'protect' && (
        <form
          onSubmit={handleProtect}
          className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 sm:p-6 space-y-5"
        >
          {pdfData.requiresUserPassword && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-700 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t('securityAlreadyLockedHint')}</span>
            </div>
          )}

          {/* User Password (Required) */}
          <div className="space-y-2">
            <label
              htmlFor="security-user-password"
              className="block text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white"
            >
              {t('securityUserPassLabel')}
            </label>
            <div className="relative">
              <input
                id="security-user-password"
                data-testid="security-user-password-input"
                type={showUserPass ? 'text' : 'password'}
                value={userPassword}
                onChange={(e) => setUserPassword(e.target.value)}
                placeholder={t('securityUserPassPlaceholder')}
                autoComplete="new-password"
                className="w-full h-11 rounded-xl border border-[#E5E7EB] dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 pe-11 text-sm font-semibold text-[#09090B] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E52521]"
              />
              <button
                type="button"
                onClick={() => setShowUserPass((v) => !v)}
                aria-label={showUserPass ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 end-2 flex items-center justify-center w-8 text-[#71717A] hover:text-[#09090B] dark:hover:text-white"
              >
                {showUserPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {/* Password Strength Meter */}
            {userPassword.length > 0 && (
              <div className="space-y-1 pt-0.5" data-testid="security-strength-meter">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-[#52525B] dark:text-[#A1A1AA]">
                    {t('securityStrengthLabel')}
                  </span>
                  <span
                    className={
                      strength.level === 'strong'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : strength.level === 'fair'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-[#E52521]'
                    }
                  >
                    {strengthText}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 h-1.5">
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={`rounded-full transition-colors ${
                        strength.score >= step
                          ? strengthColor
                          : 'bg-[#E5E7EB] dark:bg-[#26262B]'
                      }`}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Owner Password (Optional) */}
          <div className="space-y-2">
            <label
              htmlFor="security-owner-password"
              className="block text-xs sm:text-sm font-bold text-[#52525B] dark:text-[#A1A1AA]"
            >
              {t('securityOwnerPassLabel')}
            </label>
            <div className="relative">
              <input
                id="security-owner-password"
                data-testid="security-owner-password-input"
                type={showOwnerPass ? 'text' : 'password'}
                value={ownerPassword}
                onChange={(e) => setOwnerPassword(e.target.value)}
                placeholder={t('securityOwnerPassPlaceholder')}
                autoComplete="new-password"
                className="w-full h-11 rounded-xl border border-[#E5E7EB] dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 pe-11 text-sm font-semibold text-[#09090B] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E52521]"
              />
              <button
                type="button"
                onClick={() => setShowOwnerPass((v) => !v)}
                aria-label={showOwnerPass ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 end-2 flex items-center justify-center w-8 text-[#71717A] hover:text-[#09090B] dark:hover:text-white"
              >
                {showOwnerPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Permissions Checkboxes */}
          <div className="space-y-2.5">
            <span className="block text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA]">
              {t('securityPermissionsTitle')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                {
                  id: 'print',
                  label: t('securityAllowPrint'),
                  checked: allowPrinting,
                  toggle: () => setAllowPrinting((v) => !v),
                },
                {
                  id: 'copy',
                  label: t('securityAllowCopy'),
                  checked: allowCopying,
                  toggle: () => setAllowCopying((v) => !v),
                },
                {
                  id: 'modify',
                  label: t('securityAllowModify'),
                  checked: allowModifying,
                  toggle: () => setAllowModifying((v) => !v),
                },
              ].map((perm) => (
                <button
                  key={perm.id}
                  type="button"
                  role="checkbox"
                  aria-checked={perm.checked}
                  data-testid={`security-perm-${perm.id}`}
                  onClick={perm.toggle}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                    perm.checked
                      ? 'border-[#E52521]/60 bg-[#E52521]/8 text-[#09090B] dark:text-white'
                      : 'border-[#E5E7EB] dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#141416] text-[#52525B] dark:text-[#A1A1AA]'
                  }`}
                >
                  <span>{perm.label}</span>
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                      perm.checked
                        ? 'bg-[#E52521] text-white'
                        : 'border border-[#D4D4D8] dark:border-[#3F3F46]'
                    }`}
                  >
                    {perm.checked && <Check className="w-3.5 h-3.5" />}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={!userPassword.trim() || pdfData.requiresUserPassword || isProcessing}
            data-testid="security-protect-submit-btn"
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm sm:text-base font-extrabold disabled:opacity-45 transition-all"
          >
            {isProcessing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            <span>{t('securityProtectBtn')}</span>
          </button>
        </form>
      )}

      {/* UNLOCK FORM */}
      {pdfData && mode === 'unlock' && (
        <form
          onSubmit={handleUnlock}
          className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 sm:p-6 space-y-5"
        >
          <div className="space-y-2">
            <label
              htmlFor="security-unlock-password"
              className="block text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white"
            >
              {t('securityCurrentPassLabel')}
            </label>
            <div className="relative">
              <input
                id="security-unlock-password"
                data-testid="security-unlock-password-input"
                type={showUnlockPass ? 'text' : 'password'}
                value={unlockPassword}
                onChange={(e) => {
                  setUnlockPassword(e.target.value);
                  setUnlockError('');
                }}
                placeholder={t('securityCurrentPassPlaceholder')}
                className="w-full h-11 rounded-xl border border-[#E5E7EB] dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#141416] px-3.5 pe-11 text-sm font-semibold text-[#09090B] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#E52521]"
              />
              <button
                type="button"
                onClick={() => setShowUnlockPass((v) => !v)}
                aria-label={showUnlockPass ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 end-2 flex items-center justify-center w-8 text-[#71717A] hover:text-[#09090B] dark:hover:text-white"
              >
                {showUnlockPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {unlockError && (
              <div
                data-testid="security-unlock-error"
                className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{unlockError}</span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isProcessing}
            data-testid="security-unlock-submit-btn"
            className="w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-sm sm:text-base font-extrabold disabled:opacity-45 transition-all"
          >
            {isProcessing ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Unlock className="w-4 h-4" />
            )}
            <span>{t('securityUnlockBtn')}</span>
          </button>
        </form>
      )}

      {/* OUTPUT CARD */}
      {output && (
        <div
          data-testid="security-output-card"
          className="animate-tab-fade rounded-2xl border border-emerald-500/35 bg-emerald-50/70 dark:bg-[#0A1812] p-5 space-y-4"
        >
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-[#09090B] dark:text-white">
                {output.mode === 'protect'
                  ? t('securityProtectSuccess')
                  : t('securityUnlockSuccess')}
              </p>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate mt-0.5">
                <bdi>{output.name}</bdi> · {formatFileSize(output.bytes.byteLength)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {onSaveToVault && (
              <button
                type="button"
                disabled={isSavingVault || savedToVault}
                data-testid="security-save-vault-btn"
                onClick={handleSaveToVault}
                className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E52521]/50 bg-[#E52521]/10 hover:bg-[#E52521]/20 text-[#E52521] text-xs sm:text-sm font-extrabold disabled:opacity-60"
              >
                <FolderPlus className="w-4 h-4 shrink-0" />
                <span>
                  {savedToVault
                    ? isEn
                      ? 'Saved to Vault'
                      : 'تم الحفظ في الخزنة'
                    : t('securitySaveVaultBtn')}
                </span>
              </button>
            )}

            <button
              type="button"
              data-testid="security-download-btn"
              onClick={() => downloadBytesDirect(output.bytes, output.name)}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs sm:text-sm font-extrabold"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {output.mode === 'protect'
                  ? t('securityDownloadLockedBtn')
                  : t('securityDownloadUnlockedBtn')}
              </span>
            </button>

            {onOpenBytesInReader && (
              <button
                type="button"
                data-testid="security-open-reader-btn"
                onClick={() => onOpenBytesInReader(output.bytes, output.name)}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-[#2A2A30] bg-white dark:bg-[#141418] text-[#09090B] dark:text-white text-xs sm:text-sm font-bold hover:border-[#E52521]/60"
              >
                <BookOpen className="w-4 h-4 text-[#E52521]" />
                <span>{t('securityOpenInReaderBtn')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      <ToolInfoAccordion tool={tool} />

      {/* V3.0 Part 3B — Sticky Non-Clipped Mobile Action Footer */}
      {pdfData && (
        <StickyActionFooter className="lg:hidden" testId="protect-sticky-footer">
          {output ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => downloadBytesDirect(output.bytes, output.name)}
                data-testid="security-mobile-download-btn"
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold active:scale-[0.97] transition-all"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>
                  {output.mode === 'protect'
                    ? t('securityDownloadLockedBtn')
                    : t('securityDownloadUnlockedBtn')}
                </span>
              </button>
              {onSaveToVault && !savedToVault && (
                <button
                  type="button"
                  disabled={isSavingVault}
                  onClick={handleSaveToVault}
                  className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-3 rounded-xl border border-[#E52521]/50 bg-[#E52521]/10 text-[#E52521] text-xs font-extrabold active:scale-[0.97] shrink-0"
                >
                  <FolderPlus className="w-4 h-4 shrink-0" />
                  <span>{t('securitySaveVaultBtn')}</span>
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={mode === 'protect' ? handleProtect : handleUnlock}
              disabled={
                isProcessing ||
                (mode === 'protect' && (!userPassword.trim() || pdfData.requiresUserPassword))
              }
              className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#E52521] text-white text-sm font-extrabold active:scale-[0.97] disabled:opacity-45 transition-all"
            >
              {isProcessing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : mode === 'protect' ? (
                <Lock className="w-4 h-4" />
              ) : (
                <Unlock className="w-4 h-4" />
              )}
              <span>{mode === 'protect' ? t('securityProtectBtn') : t('securityUnlockBtn')}</span>
            </button>
          )}
        </StickyActionFooter>
      )}
    </div>
  );
}

export default ProtectUnlockPdfTool;
