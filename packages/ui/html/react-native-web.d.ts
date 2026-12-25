/**
 * react-native-web ships no types. These cover the surface ./tron-host.web.tsx
 * reads: the public components (typed as React Native's own, which is what RNW
 * implements) plus the internal hooks the host reuses so it behaves exactly
 * like RNW's own Pressable/Text.
 */
declare module 'react-native-web' {
  export * from 'react-native';
  export function unstable_createElement(
    component: string | import('react').ComponentType<never>,
    props: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): import('react').ReactElement;
}
declare module 'react-native-web/dist/modules/forwardedProps' {
  type List = Record<string, boolean>;
  export const defaultProps: List;
  export const accessibilityProps: List;
  export const clickProps: List;
  export const focusProps: List;
  export const keyboardProps: List;
  export const mouseProps: List;
  export const touchProps: List;
  export const styleProps: List;
}
declare module 'react-native-web/dist/modules/pick' {
  export default function pick(obj: object, list: Record<string, boolean>): Record<string, unknown>;
}
declare module 'react-native-web/dist/modules/useElementLayout' {
  export default function useElementLayout(ref: import('react').RefObject<unknown>, onLayout?: unknown): void;
}
declare module 'react-native-web/dist/modules/useHover' {
  export default function useHover(ref: import('react').RefObject<unknown>, config: Record<string, unknown>): void;
}
declare module 'react-native-web/dist/modules/useMergeRefs' {
  export default function useMergeRefs(...refs: unknown[]): (node: unknown) => void;
}
declare module 'react-native-web/dist/modules/usePlatformMethods' {
  export default function usePlatformMethods(props: Record<string, unknown>): (node: unknown) => void;
}
declare module 'react-native-web/dist/modules/usePressEvents' {
  export default function usePressEvents(
    ref: import('react').RefObject<unknown>,
    config: Record<string, unknown>,
  ): Record<string, unknown>;
}
declare module 'react-native-web/dist/exports/Text/TextAncestorContext' {
  const TextAncestorContext: import('react').Context<boolean>;
  export default TextAncestorContext;
}
declare module 'react-native-web/dist/modules/useResponderEvents' {
  export default function useResponderEvents(
    ref: import('react').RefObject<unknown>,
    config: Record<string, unknown>,
  ): void;
}
declare module 'react-native-web/dist/modules/createDOMProps' {
  export default function createDOMProps(
    elementType: string,
    props: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): Record<string, unknown>;
}
declare module 'react-native-web/dist/modules/useLocale' {
  export const LocaleProvider: import('react').ComponentType<{
    direction?: unknown;
    locale?: unknown;
    children?: import('react').ReactNode;
  }>;
}
declare module 'react-native-web/dist/modules/AccessibilityUtil/propsToAccessibilityComponent' {
  export default function propsToAccessibilityComponent(props?: Record<string, unknown>): string | undefined;
}
