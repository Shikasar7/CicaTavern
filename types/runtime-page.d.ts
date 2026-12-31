// What web/index.html adds to an old Android system WebView (Chrome 80 and up), beyond ES2020's list.
// Only what is added there: a newer function used in a page and not listed here is an error, and it
// would be one on those phones too.
interface Array<T> {
  at(index: number): T | undefined
  findLast<S extends T>(predicate: (value: T, index: number, array: T[]) => value is S, thisArg?: any): S | undefined
  findLast(predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: any): T | undefined
  findLastIndex(predicate: (value: T, index: number, array: T[]) => unknown, thisArg?: any): number
}
interface String {
  at(index: number): string | undefined
  replaceAll(searchValue: string | RegExp, replaceValue: string): string
  replaceAll(searchValue: string | RegExp, replacer: (substring: string, ...args: any[]) => string): string
}
interface ObjectConstructor {
  hasOwn(o: object, v: PropertyKey): boolean
}
