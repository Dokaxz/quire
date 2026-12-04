// The shape of a message catalog (one file per language in locales/; see index.ts).
import type en from "./locales/en";

/** A message whose words depend on a number: `{ one: "{count} error", other: "{count} errors" }`. */
export type Plural = { other: string } & Partial<Record<Intl.LDMLPluralRule, string>>;
export type Message = string | Plural;

/** English, the catalog every other one translates: it holds every key. */
export type Messages = (typeof en)["messages"];
export type Key = keyof Messages;

/**
 * Another language: its name in that language, and the messages it has translated. A key it leaves
 * out falls back to English (`i18n.test.ts` lists the ones missing); a key English doesn't have is a
 * type error. A plural in English is a plural here too, with this language's own categories.
 */
export interface Translation {
  name: string;
  messages: { [K in Key]?: Messages[K] extends string ? string : Plural };
}

/** Values put into a message's `{name}` placeholders; numbers are written in the interface's language. */
export type Params = Record<string, string | number>;
