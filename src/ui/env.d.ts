import type { PushFtpBridge } from '../electron/preload';

declare global {
  interface Window {
    pushftp: PushFtpBridge;
  }
}

export {};
