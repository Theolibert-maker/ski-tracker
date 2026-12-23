// Composants et fonctions importés depuis "scripting", recopiés de la
// documentation officielle (seulement ceux utilisés par le script).

declare module "scripting" {
  type VirtualNode = JSX.Element
  type Children = VirtualNode | string | number | boolean | null | undefined | Children[]
  type Font =
    | "largeTitle"
    | "title"
    | "title2"
    | "title3"
    | "headline"
    | "subheadline"
    | "body"
    | "callout"
    | "footnote"
    | "caption"
    | "caption2"
    | number
  type FontWeight = "ultraLight" | "thin" | "light" | "regular" | "medium" | "semibold" | "bold" | "heavy" | "black"
  type Toolbar = {
    cancellationAction?: VirtualNode
    confirmationAction?: VirtualNode
    destructiveAction?: VirtualNode
    primaryAction?: VirtualNode
    topBarLeading?: VirtualNode
    topBarTrailing?: VirtualNode
    bottomBar?: VirtualNode
  }
  type ModalPresentation = {
    isPresented: boolean
    onChanged: (isPresented: boolean) => void
    content: VirtualNode
  }
  type CommonProps = {
    key?: string | number
    font?: Font
    fontWeight?: FontWeight
    foregroundStyle?: string
    navigationTitle?: string
    navigationBarTitleDisplayMode?: "automatic" | "inline" | "large"
    toolbar?: Toolbar
    disabled?: boolean
    sheet?: ModalPresentation | ModalPresentation[]
  }

  export function NavigationStack(props: CommonProps & { children?: Children }): VirtualNode
  export function List(props: CommonProps & { children?: Children }): VirtualNode
  export function Section(props: CommonProps & { header?: VirtualNode; footer?: VirtualNode; children?: Children }): VirtualNode
  export function Text(props: CommonProps & { monospacedDigit?: boolean; children?: Children }): VirtualNode
  export function Button(
    props: CommonProps & {
      title?: string
      systemImage?: string
      action: () => void
      role?: "destructive" | "cancel" | "close" | "confirm"
      children?: Children
    },
  ): VirtualNode
  export function Toggle(
    props: CommonProps & { title?: string; systemImage?: string; value: boolean; onChanged: (value: boolean) => void },
  ): VirtualNode
  export function VStack(props: CommonProps & { alignment?: "leading" | "center" | "trailing"; spacing?: number; children?: Children }): VirtualNode
  export function HStack(
    props: CommonProps & {
      alignment?: "top" | "center" | "bottom" | "firstTextBaseline" | "lastTextBaseline"
      spacing?: number
      children?: Children
    },
  ): VirtualNode
  export function Spacer(props: CommonProps & { minLength?: number }): VirtualNode
  export function LabeledContent(props: CommonProps & { title: string; value?: string; children?: Children }): VirtualNode

  export namespace Navigation {
    function present(options: { element: VirtualNode }): Promise<unknown>
    function useDismiss(): () => void
  }
  export namespace Script {
    function exit(result?: unknown): void
    function hasFullAccess(): boolean
  }

  export function useState<T>(initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void]
  export function useEffect(effect: () => void | (() => void), deps?: unknown[]): void
  export function useRef<T>(initial: T): { current: T }
}
