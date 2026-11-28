/**
 * Mã an toàn dạng số của Signal (NumericFingerprint v0), tính bằng SHA-512 của WebCrypto.
 *
 * Cho ra ĐÚNG kết quả của FingerprintGenerator trong thư viện (có test đối chiếu từng chữ số). Không dùng
 * bản của thư viện vì nó chạy hàng nghìn vòng băm trên msrcrypto (JavaScript thuần): trong Chrome từng
 * mất 47 giây. Đây chỉ là chuỗi hiển thị băm từ khóa CÔNG KHAI, không phải thao tác mã hóa.
 */
export const FINGERPRINT_ITERATIONS = 5200;

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

async function half(identifier: string, key: Uint8Array, iterations: number): Promise<string> {
  const id = Uint8Array.from(identifier, (c) => c.charCodeAt(0));
  let data: Uint8Array = concat(new Uint8Array(2), key, id); // 2 byte đầu = phiên bản 0
  for (let i = 0; i < iterations; i++)
    data = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-512', concat(data, key)));
  let digits = '';
  for (let at = 0; at < 30; at += 5) {
    let chunk = 0;
    for (let i = 0; i < 5; i++) chunk = chunk * 256 + data[at + i]!;
    digits += String(chunk % 100000).padStart(5, '0');
  }
  return digits;
}

/** 60 chữ số, giống nhau ở cả hai phía. */
export async function safetyNumber(
  localId: string,
  localKey: ArrayBuffer,
  remoteId: string,
  remoteKey: ArrayBuffer,
  iterations = FINGERPRINT_ITERATIONS,
): Promise<string> {
  const halves = await Promise.all([
    half(localId, new Uint8Array(localKey), iterations),
    half(remoteId, new Uint8Array(remoteKey), iterations),
  ]);
  return halves.sort().join('');
}
