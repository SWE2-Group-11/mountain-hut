export function isValidEmail(email: string): boolean {
  const at = email.indexOf('@');
  const dot = email.indexOf('.', at + 2);

  return at > 0 && dot !== -1 && dot < email.length - 1
    && email.indexOf('@', at + 1) === -1 && !/\s/.test(email);
}