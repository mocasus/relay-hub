import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { RippleButton, RippleButtonRipples } from '@animate-ui/react/primitives/buttons/ripple';
import {
  ReducedMotionConfig,
  blur,
  scale,
  shift,
  useMotionTokens,
  useShouldReduceMotion,
} from '@animate-ui/react/utils/motion';
import { Database, Palette, Zap } from 'lucide-react';
import type {
  AppSettings,
  DiagnosticsResponse,
  WhatsAppAccountRecord,
  WhatsAppSessionStatus,
  XCookieHealth,
} from '../../../src/shared/types';
import { api } from '../api';
import { PlatformIcon } from './PlatformIcon';
import { TabSkeleton } from './TabSkeleton';
import { XDeleteTweetsModal } from './XDeleteTweetsModal';
import { useFinePointer } from '../utils/useFinePointer';
import { SETTINGS_SECTIONS, type SettingsSectionId } from './settings/shared';
import { SettingsXSection } from './settings/SettingsXSection';
import { SettingsDeliverySection } from './settings/SettingsDeliverySection';
import { SettingsAppearanceSection } from './settings/SettingsAppearanceSection';
import { SettingsSystemSection } from './settings/SettingsSystemSection';

interface SettingsTabProps {
  whatsappStatus: WhatsAppSessionStatus | null;
  waAccounts: WhatsAppAccountRecord[];
  theme: 'dark' | 'light';
  privacyHidden: boolean;
  autoPrivacy: boolean;
  density: 'comfortable' | 'compact';
  accent: 'emerald' | 'blue' | 'amber' | 'violet' | 'mono';
  authEnabled: boolean;
  authSource: 'env' | 'settings' | 'none';
  onAuthChanged: (next: { enabled: boolean; source: 'env' | 'settings' | 'none' }) => void;
  onLockNow: () => void;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onToggleAutoPrivacy: () => void;
  onChangeDensity: (d: 'comfortable' | 'compact') => void;
  onChangeAccent: (a: 'emerald' | 'blue' | 'amber' | 'violet' | 'mono') => void;
  onOpenQr: (accountId?: string) => void;
  onSaved: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function SettingsTab({
  whatsappStatus,
  waAccounts,
  theme,
  privacyHidden,
  autoPrivacy,
  density,
  accent,
  authEnabled,
  authSource,
  onAuthChanged,
  onLockNow,
  onToggleTheme,
  onTogglePrivacy,
  onToggleAutoPrivacy,
  onChangeDensity,
  onChangeAccent,
  onOpenQr,
  onSaved,
  onNotify,
}: SettingsTabProps) {
  const prefersReducedMotion = useShouldReduceMotion();
  const hasFinePointer = useFinePointer();
  const { spring, transition } = useMotionTokens();
  const [[activeSection, sectionDir], setSectionState] = useState<[SettingsSectionId, number]>(['x', 0]);
  const [hoveredSection, setHoveredSection] = useState<SettingsSectionId | null>(null);
  const sectionTabRefs = useRef<Partial<Record<SettingsSectionId, HTMLButtonElement | null>>>({});
  const [form, setForm] = useState<AppSettings | null>(null);
  const [diag, setDiag] = useState<DiagnosticsResponse | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [xHealth, setXHealth] = useState<XCookieHealth | null>(null);
  const [xCleanerModalOpen, setXCleanerModalOpen] = useState(false);

  const refreshDiagnostics = useCallback(async () => {
    setLoadingDiag(true);
    try {
      const [res, healthRes] = await Promise.all([
        api.getDiagnostics(),
        api.getXHealth().catch(() => null),
      ]);
      setDiag(res);
      if (healthRes?.health) setXHealth(healthRes.health);
    } catch {
      // Keep previous diagnostics snapshot
    } finally {
      setLoadingDiag(false);
    }
  }, []);

  useEffect(() => {
    void api.getSettings().then((res) => setForm(res.settings));
    void api
      .getXHealth()
      .then((res) => {
        setXHealth(res.health);
        if (res.health.configured && !res.health.profile) {
          void api
            .getXHealth(true)
            .then((fresh) => {
              setXHealth(fresh.health);
            })
            .catch(() => {});
        }
      })
      .catch(() => {});
    void refreshDiagnostics();
  }, [refreshDiagnostics]);

  const hasSavedXCookie = Boolean(form?.xAuthToken.trim() && form?.xCt0.trim());
  const waConnected = whatsappStatus?.status === 'CONNECTED';

  const selectSection = useCallback((nextId: SettingsSectionId) => {
    setSectionState(([currId]) => {
      if (currId === nextId) return [currId, 0];
      const currIdx = SETTINGS_SECTIONS.findIndex((s) => s.id === currId);
      const nextIdx = SETTINGS_SECTIONS.findIndex((s) => s.id === nextId);
      return [nextId, nextIdx >= currIdx ? 1 : -1];
    });
  }, []);

  const handleSectionTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') {
        nextIndex = (currentIndex + 1) % SETTINGS_SECTIONS.length;
      } else if (event.key === 'ArrowLeft') {
        nextIndex = (currentIndex - 1 + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = SETTINGS_SECTIONS.length - 1;
      }
      if (nextIndex === null) return;
      event.preventDefault();
      const target = SETTINGS_SECTIONS[nextIndex];
      selectSection(target.id);
      sectionTabRefs.current[target.id]?.focus();
    },
    [selectSection]
  );

  if (!form) {
    return <TabSkeleton variant="settings" />;
  }

  const sectionVariants = {
    initial: (dir: number) =>
      prefersReducedMotion
        ? { opacity: 0, filter: blur.disclosure }
        : {
            opacity: 0,
            x: dir * shift.step,
            y: 4,
            scale: 0.992,
            filter: blur.panel,
          },
    animate: {
      opacity: 1,
      x: 0,
      y: 0,
      scale: 1,
      filter: 'blur(0px)',
      transition: transition.panelIn,
    },
    exit: (dir: number) =>
      prefersReducedMotion
        ? { opacity: 0, filter: blur.disclosure, transition: transition.panelOut }
        : {
            opacity: 0,
            x: dir * -shift.step,
            y: -2,
            scale: 0.992,
            filter: blur.panel,
            transition: transition.panelOut,
          },
  };

  return (
    <ReducedMotionConfig>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">Settings</h1>
          <p className="mt-1 text-sm text-[var(--fg-secondary)]">
            Atur koneksi X, driver &amp; pool WhatsApp, kontrol anti-spam, tampilan, serta backup sistem dalam kategori terpisah.
          </p>
        </div>

        {/* Liquid Glass Category Switcher with Water Ripple & Meniscus Indicator */}
        <div
          role="tablist"
          aria-label="Kategori pengaturan"
          onMouseLeave={() => setHoveredSection(null)}
          className="liquid-nav-track grid grid-cols-2 gap-1.5 p-1.5 sm:grid-cols-4"
        >
          {SETTINGS_SECTIONS.map((sec, idx) => {
            const active = activeSection === sec.id;
            const hovered = hasFinePointer && hoveredSection === sec.id && !active;
            const isLive =
              sec.id === 'x'
                ? hasSavedXCookie
                : sec.id === 'delivery'
                  ? waConnected
                  : sec.id === 'appearance'
                    ? authEnabled
                    : false;
            const showDot = sec.id === 'x' || sec.id === 'delivery' || (sec.id === 'appearance' && authEnabled);
            const dotColor = isLive ? 'var(--signal-live)' : 'var(--fg-secondary)';

            return (
              <div
                key={sec.id}
                className="relative"
                onMouseEnter={hasFinePointer ? () => setHoveredSection(sec.id) : undefined}
              >
                {hovered && (
                  <motion.span
                    layoutId="settings-nav-hover"
                    transition={prefersReducedMotion ? transition.instant : spring.highlight}
                    aria-hidden="true"
                    className="liquid-pill-hover"
                  />
                )}

                {active && (
                  <>
                    <motion.span
                      layoutId="settings-section-pill"
                      transition={prefersReducedMotion ? transition.instant : spring.thumb}
                      aria-hidden="true"
                      className="liquid-pill-active"
                    />
                    <motion.span
                      layoutId="settings-meniscus"
                      transition={prefersReducedMotion ? transition.instant : spring.thumb}
                      aria-hidden="true"
                      className="liquid-meniscus"
                    />
                  </>
                )}

                <RippleButton
                  ref={(el) => {
                    sectionTabRefs.current[sec.id] = el;
                  }}
                  id={`settings-tab-${sec.id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls={`settings-panel-${sec.id}`}
                  tabIndex={active ? 0 : -1}
                  tapScale={scale.choice}
                  transition={spring.press}
                  onClick={() => selectSection(sec.id)}
                  onKeyDown={(e) => handleSectionTabKeyDown(e, idx)}
                  className={`group relative z-10 flex min-h-[62px] w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'text-[var(--fg-primary)]'
                      : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
                  }`}
                >
                  <RippleButtonRipples scale={12} className="liquid-ripple-wave" />

                  <motion.span
                    aria-hidden="true"
                    data-active={active ? 'true' : 'false'}
                    animate={{
                      transform: active && !prefersReducedMotion ? 'scale(1.06)' : 'scale(1)',
                    }}
                    transition={prefersReducedMotion ? transition.instant : spring.checkPop}
                    className="liquid-icon-well relative z-10 shrink-0"
                  >
                    {sec.id === 'x' && <PlatformIcon platform="x" size={14} />}
                    {sec.id === 'delivery' && (
                      <Zap className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.75} />
                    )}
                    {sec.id === 'appearance' && (
                      <Palette className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.75} />
                    )}
                    {sec.id === 'system' && (
                      <Database className="h-3.5 w-3.5" strokeWidth={active ? 2.1 : 1.75} />
                    )}
                  </motion.span>

                  <span className="relative z-10 min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-[13px] font-semibold tracking-[-0.01em]">
                        {sec.label}
                      </span>
                      {showDot && (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor: dotColor,
                            boxShadow: isLive
                              ? '0 0 8px color-mix(in srgb, var(--signal-live) 75%, transparent)'
                              : undefined,
                          }}
                        />
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] leading-tight text-[var(--fg-secondary)]">
                      {sec.desc}
                    </span>
                  </span>
                </RippleButton>
              </div>
            );
          })}
        </div>

        {/* Direction-Aware Fluid Water-Wave Settings Panel */}
        <div className="relative overflow-x-clip">
          <AnimatePresence mode="popLayout" initial={false} custom={sectionDir}>
            {activeSection === 'x' && (
              <motion.div
                key="settings-sec-x"
                id="settings-panel-x"
                aria-labelledby="settings-tab-x"
                role="tabpanel"
                custom={sectionDir}
                variants={sectionVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <SettingsXSection
                  form={form}
                  onFormChange={setForm}
                  xHealth={xHealth}
                  onXHealthChange={setXHealth}
                  privacyHidden={privacyHidden}
                  hasSavedXCookie={hasSavedXCookie}
                  onOpenCleaner={() => setXCleanerModalOpen(true)}
                  onSaved={onSaved}
                  onNotify={onNotify}
                  onRefreshDiagnostics={refreshDiagnostics}
                />
              </motion.div>
            )}

            {activeSection === 'delivery' && (
              <motion.div
                key="settings-sec-delivery"
                id="settings-panel-delivery"
                aria-labelledby="settings-tab-delivery"
                role="tabpanel"
                custom={sectionDir}
                variants={sectionVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-6"
              >
                <SettingsDeliverySection
                  form={form}
                  onFormChange={setForm}
                  whatsappStatus={whatsappStatus}
                  waAccounts={waAccounts}
                  privacyHidden={privacyHidden}
                  onOpenQr={onOpenQr}
                  onSaved={onSaved}
                  onNotify={onNotify}
                  onRefreshDiagnostics={refreshDiagnostics}
                />
              </motion.div>
            )}

            {activeSection === 'appearance' && (
              <motion.div
                key="settings-sec-appearance"
                id="settings-panel-appearance"
                aria-labelledby="settings-tab-appearance"
                role="tabpanel"
                custom={sectionDir}
                variants={sectionVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-4"
              >
                <SettingsAppearanceSection
                  theme={theme}
                  privacyHidden={privacyHidden}
                  autoPrivacy={autoPrivacy}
                  density={density}
                  accent={accent}
                  authEnabled={authEnabled}
                  authSource={authSource}
                  onAuthChanged={onAuthChanged}
                  onLockNow={onLockNow}
                  onToggleTheme={onToggleTheme}
                  onTogglePrivacy={onTogglePrivacy}
                  onToggleAutoPrivacy={onToggleAutoPrivacy}
                  onChangeDensity={onChangeDensity}
                  onChangeAccent={onChangeAccent}
                  onNotify={onNotify}
                />
              </motion.div>
            )}

            {activeSection === 'system' && (
              <motion.div
                key="settings-sec-system"
                id="settings-panel-system"
                aria-labelledby="settings-tab-system"
                role="tabpanel"
                custom={sectionDir}
                variants={sectionVariants}
                initial="initial"
                animate="animate"
                exit="exit"
                className="space-y-8"
              >
                <SettingsSystemSection
                  retentionDays={form.retentionDays}
                  diag={diag}
                  loadingDiag={loadingDiag}
                  privacyHidden={privacyHidden}
                  authEnabled={authEnabled}
                  onRefreshDiagnostics={refreshDiagnostics}
                  onSaved={onSaved}
                  onNotify={onNotify}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Mounted outside tab AnimatePresence so modal state is never interrupted */}
        <XDeleteTweetsModal
          open={xCleanerModalOpen}
          onClose={() => setXCleanerModalOpen(false)}
          onNotify={onNotify}
        />
      </div>
    </ReducedMotionConfig>
  );
}
