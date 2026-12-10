/** The first word of a person's name, for "Thanks, Maya.": empty for an empty name. */
function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? ''
}

export { firstName }
