'use client';
import { Modal } from 'react-native';
import { VoiceRecorder } from '../../components';
import { Pressable, Span, View } from '@acme/ui/html';
import { Mic, X } from '@acme/app/components/icons';
import { useAudioStore } from './audio.store.ts';

/**
 * The recorder, presented as a dialog.
 *
 * All of the recording lives in the kit's `VoiceRecorder` — this only presents
 * it. A message composer wanting voice notes should mount that component
 * directly rather than reaching for this dialog.
 *
 * Mounted at the app ROOT. The editor sits inside a Gorhom bottom sheet, and a
 * Modal mounted in there stops the sheet mounting its content at all; an
 * absolute overlay instead gets confined to the sheet's box.
 */
export function AudioRecorderSheet() {
  const open = useAudioStore((state) => state.open);
  const resolve = useAudioStore((state) => state.resolve);

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => resolve(null)}>
      <View className="flex-1 items-center justify-center bg-ink-950/40 p-6">
        <View className="w-full max-w-md gap-5 overflow-hidden rounded-card border-2 border-border bg-surface-raised p-5 shadow-overlay">
          <View className="flex-row items-center gap-element">
            <Mic size={20} className="text-accent" />
            <Span className="flex-1 text-lg font-semibold text-text md:text-xl">Voice note</Span>
            <Pressable
              aria-label="Close"
              onPress={() => resolve(null)}
              className="h-11 w-11 items-center justify-center rounded-md border-2 border-border bg-surface transition-colors duration-fast hover:bg-surface-sunken active:bg-surface-sunken motion-reduce:transition-none"
            >
              <X size={18} className="text-text-muted" />
            </Pressable>
          </View>

          <VoiceRecorder
            // The whole recording, levels included — the waveform is drawn from
            // them, and this line is where they used to be discarded.
            onComplete={resolve}
            onCancel={() => resolve(null)}
          />
        </View>
      </View>
    </Modal>
  );
}
