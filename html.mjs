// Tagged template for markup. Line breaks and indentation in the source are dropped.
// Values are inserted as they are, so pass only text from this repository or checked data.
export function html(strings, ...values) {
  return strings
    .map(part => part.replace(/\n\s*/g, ''))
    .reduce((out, part, i) => out + (values[i - 1] ?? '') + part)
}
