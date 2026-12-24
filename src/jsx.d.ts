/** @types/react o'rnatilmagan, shuning uchun props'i yozilgan komponentga `key` berilsa TypeScript xato beradi. */
declare namespace JSX {
  interface IntrinsicAttributes { key?: string | number }
  interface ElementAttributesProperty { props: unknown }
  interface ElementChildrenAttribute { children: unknown }
  interface IntrinsicElements { [tag: string]: any }
}
