import { NativeModule, requireOptionalNativeModule } from 'expo';

/** A notification from a payment, bank or SMS app, as posted. Parsing happens in JS. */
export interface CapturedNotification {
  /** Android package of the app that posted it. */
  package: string;
  title: string;
  text: string;
  /** Epoch milliseconds. */
  postedAt: number;
}

type FinoraNotificationCaptureEvents = {
  onNotification: (item: CapturedNotification) => void;
};

declare class FinoraNotificationCaptureNativeModule extends NativeModule<FinoraNotificationCaptureEvents> {
  isPermissionGranted(): boolean;
  openPermissionSettings(): void;
  drainPending(): CapturedNotification[];
}

/** Null on iOS, web, Expo Go and in tests: the feature is Android-only and needs a development build. */
export default requireOptionalNativeModule<FinoraNotificationCaptureNativeModule>('FinoraNotificationCapture');
