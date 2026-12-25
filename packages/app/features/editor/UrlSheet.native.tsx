'use client';
import { useRef } from 'react';
import { Modal } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { createStore, useStore } from 'zustand';
import { buttonLook } from '../../components';
import { TextField } from '@nyc-tron/ui/components/TextField';
import { Button } from '@nyc-tron/ui/components/Button';
import { Pressable, Span, View } from '@acme/ui/html';
import { Link as LinkIcon, Video, X } from '@acme/app/components/icons';
import { YouTubeEmbed } from './YouTubeEmbed';
import { youTubeVideoId } from './youtube.ts';
import { useUrlStore } from './url.store.ts';

function createDraftStore() {
  return createStore<{ value: string; set: (value: string) => void }>((set) => ({
    value: '',
    set: (value) => set({ value }),
  }));
}

/**
 * Collect a URL.
 *
 * Built rather than delegated to `Alert.prompt`, which exists only on iOS.
 *
 * The YouTube variant PREVIEWS the video as soon as the URL parses. Pasting a
 * share link is exactly where a wrong clipboard goes unnoticed, and a preview
 * is the cheapest possible confirmation — you see the video you are about to
 * insert before you insert it. The insert action stays disabled until the URL
 * resolves to a video, so a mistyped link cannot be committed.
 */
export function UrlSheet() {
  const open = useUrlStore((state) => state.open);
  const kind = useUrlStore((state) => state.kind);
  const resolve = useUrlStore((state) => state.resolve);

  const draft = useRef<ReturnType<typeof createDraftStore> | null>(null);
  draft.current ??= createDraftStore();
  const value = useStore(draft.current, (state) => state.value);

  const isYouTube = kind === 'youtube';
  const videoId = isYouTube ? youTubeVideoId(value) : null;
  const canInsert = isYouTube ? videoId !== null : value.trim().length > 0;

  const close = (url: string | null) => {
    draft.current?.getState().set('');
    resolve(url);
  };

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => close(null)}>
      {/*
        The library's KeyboardAvoidingView, never React Native's: RN's relies on
        LayoutAnimation and the late keyboardDidShow, so Android snaps instead
        of tracking the keyboard curve. Without it the Insert and Cancel buttons
        sit BEHIND the keyboard the moment the field is focused — the dialog is
        centred, and the keyboard takes the lower half of the screen.
      */}
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <View className="flex-1 items-center justify-center bg-ink-950/40 p-6">
        <View className="w-full max-w-md gap-4 overflow-hidden rounded-card border-2 border-border bg-surface-raised p-5 shadow-overlay">
          <View className="flex-row items-center gap-element">
            {isYouTube ? (
              <Video size={20} className="text-accent" />
            ) : (
              <LinkIcon size={20} className="text-accent" />
            )}
            <Span className="flex-1 text-lg font-semibold text-text md:text-xl">
              {isYouTube ? 'YouTube video' : 'Add a link'}
            </Span>
            <Pressable
              aria-label="Close"
              onPress={() => close(null)}
              className="h-11 w-11 items-center justify-center rounded-md border-2 border-border bg-surface transition-colors duration-fast hover:bg-surface-sunken active:bg-surface-sunken motion-reduce:transition-none"
            >
              <X size={18} className="text-text-muted" />
            </Pressable>
          </View>

          <TextField id="urlsheet-native-field-1"
            label={isYouTube ? 'Video URL' : 'URL'}
            value={value}
            onChangeText={(next) => draft.current?.getState().set(next)}
            placeholder={isYouTube ? 'https://youtu.be/…' : 'https://…'}
            returnKeyType="done"
            onSubmitEditing={() => {
              if (canInsert) close(value.trim());
            }}
          />

          {/* Only once it parses — a preview slot that sits empty while typing
              would jump the dialog's height on every keystroke. */}
          {isYouTube && videoId !== null ? <YouTubeEmbed videoId={videoId} className="my-0 w-full self-stretch" /> : null}

          {isYouTube && value.trim().length > 0 && videoId === null ? (
            <Span className="text-sm text-danger">
              That does not look like a YouTube link. Paste a watch, share or Shorts URL.
            </Span>
          ) : null}

          <View className="flex-row justify-end gap-stack">
            <Button {...buttonLook({ variant: 'outline' })} title="Cancel" onPress={() => close(null)} />
            <Button
              {...buttonLook({ variant: 'primary', disabled: !canInsert })}
              title="Insert"
              disabled={!canInsert}
              onPress={() => close(value.trim())}
            />
          </View>
        </View>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
