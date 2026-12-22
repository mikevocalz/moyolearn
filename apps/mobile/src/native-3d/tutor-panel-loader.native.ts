import { Platform } from 'react-native';
/** Rive inside Viro is Android only; elsewhere the room draws the words itself. */
export async function loadTutorLessonArt() {
  if (Platform.OS !== 'android') return null;
  return (await import('./tutor-question-panel')).loadTutorLessonArt();
}
