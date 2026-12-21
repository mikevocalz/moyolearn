'use client';
/**
 * PLATFORM FORK — the a11y core of every upload surface (doc 30 §6): a REAL
 * `<input type="file">` that stays in the DOM and stays focusable, wrapped in
 * the `<label>` that is the visible control. Never a `<div onClick>` — that
 * shape is why most dropzones cannot be operated by keyboard or screen reader.
 *
 * Keyboard comes free from the platform: Tab reaches the input, Enter/Space
 * opens the browser's picker. The input is visually collapsed (1px, opacity-0)
 * rather than `display:none`, because a display-none input is removed from the
 * tab order — invisible AND unreachable is the failure this file exists to
 * prevent. Focus is painted on the label via `focus-within`, so the ring wraps
 * the thing the user sees.
 *
 * Files come back in the transport's own shape (`uri` is an object URL) so a
 * caller hands them straight to `useBunnyUpload`/the queue without a re-map.
 */
import { FileInput } from '@acme/ui/html';
import type { FileTriggerFile, FileTriggerProps } from './file-trigger.types';

export type { FileTriggerFile, FileTriggerProps };

export function FileTrigger({
  label,
  accept,
  multiple,
  disabled,
  onFiles,
  onPickRequest: _onPickRequest,
  className,
  children,
}: FileTriggerProps) {
  // The html layer's FileInput clears itself after each pick, so the same file
  // picked twice fires twice — a replaced avatar is often re-replaced with the
  // original after a mis-pick.
  const pick = (picked: File[]) =>
    onFiles(
      picked.map<FileTriggerFile>((file) => ({
        uri: URL.createObjectURL(file),
        name: file.name,
        type: file.type,
        size: file.size,
      })),
    );

  return (
    <label
      className={`relative flex cursor-pointer flex-col rounded-control focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2 ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      } ${className ?? ''}`}
    >
      <FileInput
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        aria-label={label}
        onFiles={pick}
        className="absolute h-px w-px opacity-0"
      />
      {children}
    </label>
  );
}
