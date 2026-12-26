// The Windows app (see /desktop) shows this same site and adds these functions to the page.

export interface ProresSpec {
  suggestedName: string;
  width: number;
  height: number;
  /** Exact rate as a fraction, for example "30000/1001". */
  fps: string;
}

export interface EpicDesktop {
  /** Asks where to save. Resolves to a job id, or null when the user cancels. */
  startProres(spec: ProresSpec): Promise<string | null>;
  /** Sends one RGBA frame. Resolves when the encoder is ready for the next one. */
  writeProresFrame(id: string, frame: ArrayBuffer): Promise<void>;
  /** Completes the file and resolves to its path. */
  finishProres(id: string): Promise<string>;
  cancelProres(id: string): Promise<void>;
}

/** The desktop app's functions, or undefined in a normal browser. */
export const desktopApp = (): EpicDesktop | undefined =>
  (globalThis as { epicDesktop?: EpicDesktop }).epicDesktop;

/** Always the newest installer published on GitHub. */
export const WINDOWS_APP_URL =
  'https://github.com/saikrishna-bethamcharla/Epic-Hertz-Studio/releases/latest/download/Epic-Hertz-Studio-Setup.exe';
