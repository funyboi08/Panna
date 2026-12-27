export type Format = 'epub' | 'pdf';
/** A place in a book. EPUB: section and character. PDF: page (o is always 0). */
export interface Pos { s: number; o: number }
export interface Book {
  id: string; title: string; author: string; format: Format; size: number;
  added: number; opened: number; starred: boolean; progress: number; finished: boolean;
  pos?: Pos; page?: number; pages?: number; cover?: Blob; source?: string;
  /** The white border left out on a phone, or false when the person wants the full page. */
  crop?: [number, number, number, number] | false;
}
export interface Mark {
  id: string; book: string; kind: 'highlight' | 'bookmark';
  s: number; a: number; b: number; colour?: string; text?: string; note?: string; made: number;
}
/** p is flat: x, y, thickness, x, y, thickness... in units of 1/1000 of the page width. */
export interface Stroke { t: string; c: string; w: number; p: number[]; o?: number; word?: Word }
/** Handwriting that was changed to neat letters. Its stroke has the tool 'word', and p holds two corners of the space it takes. */
export interface Word { text: string; /** the letters: a key of NEAT */ f: string; /** size of the letters, the line they stand on, and how far they are stretched */ z: number; y: number; k: number; /** what was written by hand, to go back to */ was: Stroke[]; /** other guesses */ alt: string[] }
export interface BookInk { book: string; s: number; strokes: Stroke[] }
export type Paper = 'Squared' | 'Lined' | 'Dotted' | 'Plain';
export interface Notebook { id: string; title: string; paper: Paper; pages: number; made: number; changed: number; last: number }
export interface NotePage { nb: string; n: number; strokes: Stroke[] }
export interface TocItem { label: string; s: number; id?: string; level: number; o?: number }
/** What Panna learns by reading a book through once: the length of each part, and its contents list. */
export interface About { chars: number[]; toc: TocItem[] }
