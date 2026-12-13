export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function textField(value, name, maxLength) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.includes("\0") || text.length > maxLength) {
    throw new RequestError(400, "Enter a " + name + " between 1 and " + maxLength + " characters.");
  }
  return text;
}

export function credentials(body) {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = body?.password;
  if (!email || typeof password !== "string" || !password.trim()) {
    throw new RequestError(400, "Enter both your email and password.");
  }
  if (email.length > 254 || email.includes("\0") || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    throw new RequestError(400, "Enter a valid email address.");
  }
  return { email, password };
}

// bcrypt uses at most 72 bytes. Reject longer input instead of silently truncating it.
export function validPassword(password) {
  return [...password].length >= 8 && Buffer.byteLength(password, "utf8") <= 72;
}
