// Test helpers only: no production module imports this file.
// The server render of a component has comments and the scoped class of Svelte in it.

// The markup without the comments that Svelte adds, so a test reads the elements.
export function withoutComments(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, '');
}
