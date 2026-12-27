// What the Chat page's next question is about: put here by whoever opens the page, and taken when it shows.
export type About = { readonly key: string; readonly words: string };

let about: About | undefined;

export function askNext(next: About): void {
	about = next;
}

/** What to ask about; it stays until `asked`, as a component may start twice. */
export const nextQuestion = () => about;

export function asked(): void {
	about = undefined;
}
