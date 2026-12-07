const CARD_NUMBER = /\b\d(?:[ -]?\d){12,18}\b/g;
const SECRET = /\b(password|passcode|otp|cvv|cvc|pin)(\s*(?:is|:|=)\s*)\S+/gi;

function passesLuhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function redact(text: string): string {
  return text
    .replaceAll(CARD_NUMBER, (match) =>
      passesLuhn(match.replaceAll(/\D/g, "")) ? "[card number removed]" : match,
    )
    .replaceAll(SECRET, "$1$2[removed]");
}
