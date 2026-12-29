import React from 'react';
import {
  LinkDisplayPreferenceProvider,
  LinkDisplayPreferenceSync,
} from './LinkDisplayPreferenceContext';
import { CheckboxSettingsProvider, CheckboxSettingsSync } from './CheckboxSettingsContext';
import { FontSettingsProvider } from './FontSettingsContext';
import { PageWidthProvider } from './PageWidthContext';
import { SpellcheckSettingsProvider } from './SpellcheckSettingsContext';
import { WordCountSettingsProvider } from './WordCountSettingsContext';
import { PomodoroSettingsProvider, usePomodoroSettings } from './PomodoroSettingsContext';
import { OutlineTocSettingsProvider } from './OutlineTocSettingsContext';
import { SemanticSearchSettingsProvider } from './SemanticSearchSettingsContext';

/**
 * Syncs notification settings from PomodoroSettingsContext into refs held by the caller.
 * Needed because usePomodoroTimer is called outside PomodoroSettingsProvider.
 */
function PomodoroNotificationBridge({
  soundRef,
  osNotifRef,
}: {
  soundRef: React.MutableRefObject<boolean>;
  osNotifRef: React.MutableRefObject<boolean>;
}): null {
  const { pomodoroSoundEnabled, pomodoroOsNotificationEnabled } = usePomodoroSettings();
  soundRef.current = pomodoroSoundEnabled;
  osNotifRef.current = pomodoroOsNotificationEnabled;
  return null;
}

interface EditorSettingsProvidersProps {
  pomodoroSoundEnabledRef: React.MutableRefObject<boolean>;
  pomodoroOsNotifEnabledRef: React.MutableRefObject<boolean>;
  children: React.ReactNode;
}

/**
 * Every editor-settings context provider that a window needs in order for its
 * TipTap editor(s) to read the user's real, persisted editor settings instead
 * of each provider's hard-coded module-load default. Every window that
 * renders an editable or embedded-editable TipTap editor (main window,
 * minimal/pop-out windows, Project Windows) must be wrapped in this.
 *
 * gh#110: the Project Window branch of App.tsx omitted this whole stack,
 * so its editors silently used every provider's default instead of the
 * user's setting.
 */
export const EditorSettingsProviders: React.FC<EditorSettingsProvidersProps> = ({
  pomodoroSoundEnabledRef,
  pomodoroOsNotifEnabledRef,
  children,
}) => (
  <LinkDisplayPreferenceProvider>
    <LinkDisplayPreferenceSync />
    <FontSettingsProvider>
      <PageWidthProvider>
        <SpellcheckSettingsProvider>
          <PomodoroSettingsProvider>
            <PomodoroNotificationBridge
              soundRef={pomodoroSoundEnabledRef}
              osNotifRef={pomodoroOsNotifEnabledRef}
            />
            <WordCountSettingsProvider>
              <OutlineTocSettingsProvider>
                <SemanticSearchSettingsProvider>
                  <CheckboxSettingsProvider>
                    <CheckboxSettingsSync />
                    {children}
                  </CheckboxSettingsProvider>
                </SemanticSearchSettingsProvider>
              </OutlineTocSettingsProvider>
            </WordCountSettingsProvider>
          </PomodoroSettingsProvider>
        </SpellcheckSettingsProvider>
      </PageWidthProvider>
    </FontSettingsProvider>
  </LinkDisplayPreferenceProvider>
);
