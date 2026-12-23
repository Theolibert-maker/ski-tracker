// Déclarations des API globales de l'appli Scripting utilisées par le script,
// recopiées de la documentation officielle (scriptingapp.github.io).
// Elles servent seulement à vérifier le code sur ordinateur (npm run check) :
// l'appli fournit ses propres déclarations sur l'iPhone.

declare namespace JSX {
  interface Element {
    readonly __scriptingVirtualNode?: true
  }
  interface ElementChildrenAttribute {
    children: {}
  }
  interface IntrinsicAttributes {
    key?: string | number
  }
  interface IntrinsicElements {}
}

// ------------------------------------------------------------ timers / console
declare function setTimeout(callback: (...args: any[]) => void, ms?: number, ...args: any[]): number
declare function clearTimeout(id?: number): void
declare function setInterval(callback: (...args: any[]) => void, ms?: number, ...args: any[]): number
declare function clearInterval(id?: number): void
declare const console: {
  log(...data: unknown[]): void
  error(...data: unknown[]): void
}

// ------------------------------------------------------------ HeadphoneMotionManager
type HeadphoneDeviceMotion = {
  timestamp: number
  attitude: {
    pitch: number
    roll: number
    yaw: number
    quaternion: { x: number; y: number; z: number; w: number }
  }
  rotationRate: { x: number; y: number; z: number }
  userAcceleration: { x: number; y: number; z: number }
  gravity: { x: number; y: number; z: number }
  sensorLocation: "default" | "leftHeadphone" | "rightHeadphone"
  heading?: number
  magneticField?: {
    field: { x: number; y: number; z: number }
    accuracy: "uncalibrated" | "low" | "medium" | "high"
  }
}

declare namespace HeadphoneMotionManager {
  const isAvailable: boolean
  const isActive: boolean
  function startDeviceMotionUpdates(options: {
    onUpdate: (motion: HeadphoneDeviceMotion) => void
    onError?: (error: Error) => void
  }): Promise<boolean>
  function stopDeviceMotionUpdates(): void
  function addListener(event: "connect" | "disconnect", listener: () => void): void
  function removeListener(event: "connect" | "disconnect", listener: () => void): void
}

// ------------------------------------------------------------ Location
type LocationAccuracy =
  | "best"
  | "tenMeters"
  | "hundredMeters"
  | "kilometer"
  | "threeKilometers"
  | "bestForNavigation"
  | "reduced"

type LocationInfo = {
  latitude: number
  longitude: number
  timestamp: number
}

declare namespace Location {
  type ActivityType = "other" | "automotiveNavigation" | "fitness" | "otherNavigation" | "airborne"
  const accuracy: LocationAccuracy
  function setAccuracy(accuracy: LocationAccuracy): Promise<void>
  function startUpdatingLocation(options?: { requestAlwaysAuthorization?: boolean }): Promise<{ mode: "always" | "whenInUse" }>
  function stopUpdatingLocation(): void
  function addLocationListener(listener: (location: LocationInfo) => void): void
  function removeLocationListener(listener?: (location: LocationInfo) => void): void
  const allowsBackgroundLocationUpdates: boolean
  function setAllowsBackgroundLocationUpdates(value: boolean): void
  const pausesLocationUpdatesAutomatically: boolean
  function setPausesLocationUpdatesAutomatically(value: boolean): void
  const showsBackgroundLocationIndicator: boolean
  function setShowsBackgroundLocationIndicator(value: boolean): void
  const distanceFilter: number
  function setDistanceFilter(meters: number): void
  const activityType: ActivityType
  function setActivityType(value: ActivityType): void
}

// ------------------------------------------------------------ BackgroundKeeper
declare namespace BackgroundKeeper {
  function keepAlive(): Promise<boolean>
  const isActive: Promise<boolean>
  function stopKeepAlive(): Promise<void>
}

// ------------------------------------------------------------ Speech
type SpeechSynthesisOptions = {
  isMarkdown?: boolean
  isSSML?: boolean
  pitch?: number
  rate?: number
  volume?: number
  preUtteranceDelay?: number
  postUtteranceDelay?: number
  voiceIdentifier?: string
  voiceLanguage?: string
}

declare namespace Speech {
  function speak(text: string, options?: SpeechSynthesisOptions): Promise<void>
}

// ------------------------------------------------------------ Storage
declare namespace Storage {
  function set<T>(key: string, value: T, options?: { shared: boolean }): boolean
  function get<T>(key: string, options?: { shared: boolean }): T | null
  function remove(key: string, options?: { shared: boolean }): void
  function contains(key: string, options?: { shared: boolean }): boolean
}

// ------------------------------------------------------------ FileManager / Data
interface Data {
  readonly __scriptingData?: true
}

declare namespace FileManager {
  const documentsDirectory: string
  function createDirectory(path: string, recursive?: boolean): Promise<void>
  function exists(path: string): Promise<boolean>
  function isDirectory(path: string): Promise<boolean>
  function readDirectory(path: string, recursive?: boolean): Promise<string[]>
  function readAsString(path: string): Promise<string>
  function readAsData(path: string): Promise<Data>
  function writeAsString(path: string, contents: string): Promise<void>
  function remove(path: string): Promise<void>
  function zip(srcPath: string, destPath: string, shouldKeepParent?: boolean): Promise<void>
}

declare namespace DocumentPicker {
  function exportFiles(options: { files: { data: Data; name: string }[] }): Promise<string[]>
}

// ------------------------------------------------------------ Dialog / Device
declare namespace Dialog {
  function alert(options: { message: string; title?: string; buttonLabel?: string }): Promise<void>
  function confirm(options: { message: string; title?: string; cancelLabel?: string; confirmLabel?: string }): Promise<boolean>
}

declare namespace Device {
  function setWakeLockEnabled(enabled: boolean): void
}
