// World books and their entries (server/worldbook.mjs): the book in a card (card.book) and the library's own
// (books/<id>.json), both as normalizeBook makes them.

/** What an entry keeps of SillyTavern's own fields, in its world file's names (extraOf, recursionOf). */
export interface EntryExtra {
  /** Not found through other entries. */
  excludeRecursion?: boolean
  /** Its text finds no others. */
  preventRecursion?: boolean
  /** Found only through other entries; a number: from that level of them on. */
  delayUntilRecursion?: boolean | number
  /** 聊天中 @深度: how many messages before the end. Read only where `position` is 4. */
  depth?: number
  /** 紧挨着回复, from before there was @深度: read as @深度 0, no longer set. */
  cicaSend?: 'near'
  /** A library book's entries keep whatever else the file had (group, sticky, role…), unread here. */
  [field: string]: any
}

export interface WorldEntry {
  /** As the file numbered it, as text; unlike any other of its book, but for a file that repeats one. */
  uid: string
  /** Its title. */
  comment: string
  /** Each a word, or a pattern as `/…/flags`. */
  keys: string[]
  secondaryKeys: string[]
  /** false: the secondary keys are not asked for. */
  selective: boolean
  /** SillyTavern's numbers: 0 any of the secondary keys, 1 not all of them, 2 none, 3 all. */
  selectiveLogic: number
  content: string
  constant: boolean
  enabled: boolean
  order: number
  /**
   * SillyTavern's numbers: 0 before the character, 1 after it, 2 and 3 the author's note, 4 聊天中 @深度.
   * Cards imported before positions were kept have none till backfillEntryPositions reads them again.
   */
  position: number
  caseSensitive: boolean
  wholeWords: boolean
  /** 0 to 100; counts only with useProbability. */
  probability: number
  useProbability: boolean
  /** It holds initial variables, no text for the model. Read it with isInitvar: books of before the decorator was read lack it. */
  initvar: boolean
  /** Its text has EJS. */
  hasScript: boolean
  /** Absent: it has none of SillyTavern's own fields. */
  extra?: EntryExtra
  /** Never saved: put on for a turn, where a macro in it changes each turn (chats.mjs markPerTurn). */
  perTurn?: boolean
  /** Never saved: its templates are run already, before the keywords were looked for (engine.mjs). */
  preprocessed?: boolean
}

/** Only what tells a book's entries: enough for every function that reads which entries a chat gets. */
export interface BookEntries {
  entries: WorldEntry[]
}

export interface WorldBook extends BookEntries {
  /** A card's own as a chat reads it: `card-<the card's id>`; one a card's script made: `chat-…`. */
  id: string
  name: string
  /** ISO 8601. */
  importedAt: string
  /** The library's only; its own words for the player, never sent. */
  description?: string
  /** 扫描深度 of the book itself: how many recent messages its keywords are looked for in. null or absent: as the setting says. */
  scanDepth?: number | null
  /** true: its entries kept all of SillyTavern's fields. A card's own book, and one imported before those were kept, has none. */
  extras?: boolean
}

/** What a page sends of an entry (editBook); a field left out stays. Checked as it is read, so all of it unknown. */
export type EntryChange = { [field in 'uid' | 'enabled' | 'constant' | 'caseSensitive' | 'wholeWords' | 'comment' | 'keys' | 'secondaryKeys' | 'content' | 'order' | 'position' | 'depth' | 'excludeRecursion' | 'preventRecursion' | 'delayUntilRecursion']?: unknown }

export interface BookPatch {
  entries?: EntryChange[]
  /** One new entry. */
  add?: EntryChange
  /** Uids. */
  remove?: unknown[]
  /** 拖动调整顺序: uids, in the list's new order. */
  arrange?: unknown[]
}

/** An entry a turn sends (triggeredEntries). */
export interface FoundEntry {
  /** `<book id>:<uid>`. */
  ref: string
  entry: WorldEntry
  /** Found through other entries: how far from the story. Absent: by the story itself. */
  level?: number
}

/** 递归触发: whether the text of entries found finds more; `all`: the always-on ones' too. */
export type RecursionMode = 'off' | 'keyword' | 'all'
