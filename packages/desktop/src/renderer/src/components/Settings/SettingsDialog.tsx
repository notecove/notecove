/**
 * Settings Dialog Component
 *
 * Modal dialog for application settings including:
 * - Storage Directory management
 * - User settings (username, handle)
 * - Appearance settings (dark mode)
 *
 * In browser mode, some tabs are hidden as they require Electron features.
 */

import { DialogHeader } from '../DialogHeader/DialogHeader';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Dialog,
  DialogContent,
  DialogActions,
  Button,
  Tabs,
  Tab,
  Box,
  IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { SecuritySettings } from './SecuritySettings';
import { StorageDirectorySettings, type AttachSuggestion } from './StorageDirectorySettings';
import { UserSettings } from './UserSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { OEmbedSettings } from './OEmbedSettings';
import { AdvancedSettings } from './AdvancedSettings';
import { CLIAuthSettings } from './CLIAuthSettings';
import { KeyboardShortcutsSettings } from './KeyboardShortcutsSettings';
import { AttachmentSettings } from './AttachmentSettings';
import { BibTeXSettings } from './BibTeXSettings';
import { PomodoroSettings } from './PomodoroSettings';
import { NotificationRuleSettings } from '../NotificationRules';
import { isElectron } from '../../utils/platform';
import { useFeatureFlags } from '../../contexts/FeatureFlagsContext';
import { useProfileMode } from '../../contexts/ProfileModeContext';
import { type ThemePresetId } from '../../themePresets';

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel(props: TabPanelProps) {
  const { children, value, index, ...other } = props;

  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`settings-tabpanel-${index}`}
      aria-labelledby={`settings-tab-${index}`}
      {...other}
    >
      {value === index && <Box sx={{ pt: 3 }}>{children}</Box>}
    </div>
  );
}

function a11yProps(index: number) {
  return {
    id: `settings-tab-${index}`,
    'aria-controls': `settings-tabpanel-${index}`,
  };
}

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  themePreset: ThemePresetId;
  /** Optional tab label to open directly to (e.g. "Keyboard Shortcuts") */
  initialTab?: string;
  /** An encrypted storage space to offer adding (GH #42) */
  attachSuggestion?: AttachSuggestion | null;
  onOpenReferenceLibrary?: () => void;
}

/**
 * Tab configuration for settings dialog.
 * Some tabs are only available in Electron mode or require feature flags.
 */
interface TabConfig {
  label: string;
  electronOnly: boolean;
  /** Feature flag required for this tab (if any) */
  featureFlag?: string;
  /** Hide this tab in paranoid profile mode */
  hideInParanoidMode?: boolean;
  component: React.ReactNode;
}

export const SettingsDialog: React.FC<SettingsDialogProps> = ({
  open,
  onClose,
  themePreset,
  initialTab,
  attachSuggestion,
  onOpenReferenceLibrary,
}) => {
  const [tabValue, setTabValue] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const tabsContainerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const cleanupListenersRef = useRef<() => void>(() => {});
  const inElectron = isElectron();
  const { isEnabled } = useFeatureFlags();
  const { mode: profileMode } = useProfileMode();

  const updateScrollState = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 0);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);

  // Attach listeners directly on the MUI scroller element. Called both from
  // useEffect (for JSDOM/tests and fast mounts) and from TransitionProps.onEntered
  // (for real Electron, after the dialog animation completes and layout is stable).
  const attachScrollListeners = useCallback(() => {
    const container = tabsContainerRef.current;
    if (!container) return;

    const scroller = container.querySelector<HTMLElement>('.MuiTabs-scroller');
    if (!scroller) return;

    // If already attached to this exact element, just re-measure.
    if (scrollerRef.current === scroller) {
      updateScrollState();
      return;
    }

    // Clean up any previous listeners before re-attaching.
    cleanupListenersRef.current();

    scrollerRef.current = scroller;
    scroller.addEventListener('scroll', updateScrollState);

    const ro = new ResizeObserver(updateScrollState);
    ro.observe(scroller);

    const handleWheel = (event: WheelEvent) => {
      if (event.deltaX === 0) return;
      event.preventDefault();
      scroller.scrollLeft += event.deltaX;
    };
    scroller.addEventListener('wheel', handleWheel, { passive: false });

    updateScrollState();

    cleanupListenersRef.current = () => {
      scroller.removeEventListener('scroll', updateScrollState);
      scroller.removeEventListener('wheel', handleWheel);
      ro.disconnect();
      scrollerRef.current = null;
    };
  }, [updateScrollState]);

  useEffect(() => {
    if (!open) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = () => {};
      setCanScrollLeft(false);
      setCanScrollRight(false);
      return;
    }
    // Try immediately — works in JSDOM and when dialog is already mounted.
    // TransitionProps.onEntered handles the real-browser case where the dialog
    // hasn't finished animating when this effect first runs.
    attachScrollListeners();
  }, [open, attachScrollListeners]);

  const handleScrollLeft = useCallback(() => {
    scrollerRef.current?.scrollBy({ left: -200, behavior: 'smooth' });
  }, []);

  const handleScrollRight = useCallback(() => {
    scrollerRef.current?.scrollBy({ left: 200, behavior: 'smooth' });
  }, []);

  // Define all tabs with their Electron-only status
  const allTabs: TabConfig[] = useMemo(
    () => [
      {
        label: 'Storage Directories',
        electronOnly: true,
        component: <StorageDirectorySettings attachSuggestion={attachSuggestion ?? null} />,
      },
      {
        label: 'User',
        electronOnly: false,
        component: <UserSettings />,
      },
      {
        label: 'Appearance',
        electronOnly: false,
        component: <AppearanceSettings themePreset={themePreset} />,
      },
      {
        label: 'Security',
        electronOnly: true,
        component: <SecuritySettings />,
      },
      {
        label: 'Link Previews',
        electronOnly: true,
        hideInParanoidMode: true, // Not editable in paranoid mode
        component: <OEmbedSettings />,
      },
      {
        label: 'CLI Keys',
        electronOnly: true,
        component: <CLIAuthSettings />,
      },
      {
        label: 'Attachments',
        electronOnly: true,
        component: <AttachmentSettings />,
      },
      {
        label: 'BibTeX',
        electronOnly: true,
        component: <BibTeXSettings onOpenReferenceLibrary={onOpenReferenceLibrary} />,
      },
      {
        label: 'Pomodoro',
        electronOnly: false,
        component: <PomodoroSettings />,
      },
      {
        label: 'Notifications',
        electronOnly: true,
        component: <NotificationRuleSettings />,
      },
      {
        label: 'Advanced',
        electronOnly: true,
        component: <AdvancedSettings />,
      },
      {
        label: 'Keyboard Shortcuts',
        electronOnly: false,
        component: <KeyboardShortcutsSettings />,
      },
    ],
    [themePreset, attachSuggestion, onOpenReferenceLibrary]
  );

  // Filter tabs based on platform, feature flags, and profile mode
  const visibleTabs = useMemo(
    () =>
      allTabs.filter((tab) => {
        // Check platform requirement
        if (tab.electronOnly && !inElectron) return false;
        // Check feature flag requirement
        if (tab.featureFlag && !isEnabled(tab.featureFlag)) return false;
        // Check paranoid mode restriction
        if (tab.hideInParanoidMode && profileMode === 'paranoid') return false;
        return true;
      }),
    [allTabs, inElectron, isEnabled, profileMode]
  );

  // Set initial tab when dialog opens, or reset to first tab when it closes
  useEffect(() => {
    if (open && initialTab) {
      const idx = visibleTabs.findIndex((t) => t.label === initialTab);
      setTabValue(idx >= 0 ? idx : 0);
    } else if (!open) {
      setTabValue(0);
    }
  }, [open, initialTab, visibleTabs]);

  const handleTabChange = (_event: React.SyntheticEvent, newValue: number) => {
    setTabValue(newValue);
  };

  const handleClose = () => {
    setTabValue(0); // Reset to first tab
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      aria-labelledby="settings-dialog-title"
      slotProps={{
        paper: { sx: { height: '600px' } },
        transition: {
          // Attach/re-measure after the dialog's enter animation completes so that
          // layout is stable and the scroller has its real clientWidth in Electron.
          onEntered: attachScrollListeners,
        },
      }}
    >
      <DialogHeader
        titleId="settings-dialog-title"
        title="Settings"
        actions={
          <IconButton
            aria-label="close"
            onClick={handleClose}
            sx={{ color: (theme) => theme.palette.grey[500] }}
          >
            <CloseIcon />
          </IconButton>
        }
      />
      <DialogContent dividers>
        <Box
          ref={tabsContainerRef}
          sx={{ borderBottom: 1, borderColor: 'divider', position: 'relative' }}
        >
          <Tabs
            value={tabValue}
            onChange={handleTabChange}
            aria-label="settings tabs"
            variant="scrollable"
            scrollButtons={false}
          >
            {visibleTabs.map((tab, index) => (
              <Tab key={tab.label} label={tab.label} {...a11yProps(index)} />
            ))}
          </Tabs>
          {canScrollLeft && (
            <IconButton
              aria-label="Scroll tabs left"
              size="small"
              onClick={handleScrollLeft}
              sx={{
                position: 'absolute',
                left: 0,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 1,
                bgcolor: 'background.paper',
                boxShadow: 1,
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <ChevronLeftIcon fontSize="small" />
            </IconButton>
          )}
          {canScrollRight && (
            <IconButton
              aria-label="Scroll tabs right"
              size="small"
              onClick={handleScrollRight}
              sx={{
                position: 'absolute',
                right: 0,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 1,
                bgcolor: 'background.paper',
                boxShadow: 1,
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <ChevronRightIcon fontSize="small" />
            </IconButton>
          )}
        </Box>
        {visibleTabs.map((tab, index) => (
          <TabPanel key={tab.label} value={tabValue} index={index}>
            {tab.component}
          </TabPanel>
        ))}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};
