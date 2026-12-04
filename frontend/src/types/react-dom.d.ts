// react-dom is already installed (it is what react-native-web uses to draw the website), but its type package is not.
// Only createPortal is used, by the PESO Admin website's popup (src/components/WebAlertHost.web.tsx).
declare module 'react-dom' {
  import type { ReactNode, ReactPortal } from 'react';

  export function createPortal(children: ReactNode, container: Element | DocumentFragment): ReactPortal;
}
