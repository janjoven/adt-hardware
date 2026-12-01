/** Ported from legacy syntaxHighlightJSON(). Escapes HTML first, so the output is safe to inject. */
export function highlightJson(obj: unknown): string {
  const str = JSON.stringify(obj, null, 2).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return str.replace(
    /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g,
    (m) => {
      let cls = 'json-number';
      if (m.startsWith('"')) cls = m.endsWith(':') ? 'json-key' : 'json-string';
      else if (/true|false|null/.test(m)) cls = 'json-bool';
      return `<span class="${cls}">${m}</span>`;
    },
  );
}
