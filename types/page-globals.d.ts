// What the apps around the page put on its window.
interface Window {
  /** The app the page is shown in (Mac, iPhone, Android): what it does for the page. Absent in a browser. */
  cicatavernNative?: Record<string, any>
  /** The Android app's bridge (saveFile, saveDownload and the like, each asked with the key of its cookie). Absent elsewhere. */
  AgentTavernAndroid?: Record<string, any>
  /** WebKit's way to the Mac's and the iPhone's app. */
  webkit?: { messageHandlers?: Record<string, { postMessage(message: unknown): void } | undefined> }
  /** In the trial's own frame only (web/frame-world.js trial): what the page inside it calls, handed an object and then told whether it is the same one. */
  shared?: <T extends { seen?: boolean }>(one: T) => T
  found?: (together: boolean) => void
}
