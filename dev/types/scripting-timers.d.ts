// Minuteries et console de l'appli Scripting (déjà fournies par Node pour les tests).

declare function setTimeout(callback: (...args: any[]) => void, ms?: number, ...args: any[]): number
declare function clearTimeout(id?: number): void
declare function setInterval(callback: (...args: any[]) => void, ms?: number, ...args: any[]): number
declare function clearInterval(id?: number): void
declare const console: {
  log(...data: unknown[]): void
  error(...data: unknown[]): void
}

