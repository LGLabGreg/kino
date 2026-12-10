/** Whether `email` reads as an address: a name, an @, and a domain with a dot between its parts. What a person can mistype, not every RFC 5322 form. */
function looksLikeEmail(email: string) {
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email.trim())
}

/** What is wrong with the email a form asks for, or null: a Field's `validate`. */
function emailProblem(value: string) {
  if (!value.trim()) return 'Enter your email.'
  return looksLikeEmail(value) ? null : 'Enter an email such as name@example.com.'
}

export { emailProblem, looksLikeEmail }
