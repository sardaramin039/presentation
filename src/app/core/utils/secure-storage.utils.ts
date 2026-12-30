/**
 * Secure Data Protection Utility (AES-256-GCM with PBKDF2-SHA-256).
 * A caller-supplied secret is mandatory. No application-wide key is embedded.
 */

export interface EncryptedDataPayload {
  ciphertext: string;
  iv: string;
  salt: string;
  iterations: number;
  algorithm: 'AES-256-GCM';
}

export class SecureStorageUtils {
  private static readonly ALGORITHM_NAME = 'AES-GCM';
  private static readonly KEY_LENGTH = 256;
  private static readonly IV_BYTE_LENGTH = 12;
  private static readonly SALT_BYTE_LENGTH = 16;
  private static readonly PBKDF2_ITERATIONS = 310_000;
  private static readonly MIN_SECRET_LENGTH = 16;
  private static readonly MAX_SECRET_LENGTH = 1024;
  private static readonly MIN_ALLOWED_ITERATIONS = 100_000;
  private static readonly MAX_ALLOWED_ITERATIONS = 1_000_000;

  private static validateSecret(secret: string): void {
    if (
      typeof secret !== 'string' ||
      secret.length < this.MIN_SECRET_LENGTH ||
      secret.length > this.MAX_SECRET_LENGTH
    ) {
      throw new Error('A caller-supplied secret of 16 to 1024 characters is required.');
    }
  }

  private static async deriveKey(
    passphrase: string,
    salt: Uint8Array,
    iterations: number
  ): Promise<CryptoKey> {
    if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
      throw new Error('Web Crypto API is not available in this environment.');
    }
    this.validateSecret(passphrase);
    if (salt.byteLength !== this.SALT_BYTE_LENGTH) {
      throw new Error('Invalid encryption salt.');
    }
    if (
      !Number.isSafeInteger(iterations) ||
      iterations < this.MIN_ALLOWED_ITERATIONS ||
      iterations > this.MAX_ALLOWED_ITERATIONS
    ) {
      throw new Error('Invalid PBKDF2 iteration count.');
    }

    const encoder = new TextEncoder();
    const material = await globalThis.crypto.subtle.importKey(
      'raw',
      encoder.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    return globalThis.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations,
        hash: 'SHA-256'
      },
      material,
      { name: this.ALGORITHM_NAME, length: this.KEY_LENGTH },
      false,
      ['encrypt', 'decrypt']
    );
  }

  /** Encrypts using a fresh 16-byte salt and 12-byte GCM nonce. */
  public static async encrypt(
    plainText: string,
    customSecret: string
  ): Promise<EncryptedDataPayload> {
    if (typeof plainText !== 'string' || !plainText) {
      throw new Error('Plaintext string is required for encryption.');
    }
    this.validateSecret(customSecret);

    const cryptoApi = globalThis.crypto;
    if (typeof cryptoApi === 'undefined' || !cryptoApi.subtle) {
      throw new Error('Web Crypto API is not available in this environment.');
    }

    const saltBytes = cryptoApi.getRandomValues(new Uint8Array(this.SALT_BYTE_LENGTH));
    const ivBytes = cryptoApi.getRandomValues(new Uint8Array(this.IV_BYTE_LENGTH));
    const key = await this.deriveKey(customSecret, saltBytes, this.PBKDF2_ITERATIONS);
    const encryptedBuffer = await cryptoApi.subtle.encrypt(
      { name: this.ALGORITHM_NAME, iv: ivBytes as unknown as BufferSource },
      key,
      new TextEncoder().encode(plainText)
    );

    return {
      ciphertext: this.arrayBufferToBase64(encryptedBuffer),
      iv: this.uint8ArrayToBase64(ivBytes),
      salt: this.uint8ArrayToBase64(saltBytes),
      iterations: this.PBKDF2_ITERATIONS,
      algorithm: 'AES-256-GCM'
    };
  }

  /** Decrypts only versioned payloads that contain a salt and bounded KDF cost. */
  public static async decrypt(
    payload: EncryptedDataPayload,
    customSecret: string
  ): Promise<string> {
    if (
      !payload ||
      typeof payload.ciphertext !== 'string' ||
      !payload.ciphertext ||
      typeof payload.iv !== 'string' ||
      typeof payload.salt !== 'string' ||
      payload.algorithm !== 'AES-256-GCM'
    ) {
      throw new Error('Invalid or unsupported encrypted payload.');
    }
    this.validateSecret(customSecret);

    const ivBytes = this.base64ToUint8Array(payload.iv);
    const saltBytes = this.base64ToUint8Array(payload.salt);
    if (ivBytes.byteLength !== this.IV_BYTE_LENGTH || saltBytes.byteLength !== this.SALT_BYTE_LENGTH) {
      throw new Error('Invalid encryption nonce or salt length.');
    }

    const key = await this.deriveKey(customSecret, saltBytes, payload.iterations);
    const decryptedBuffer = await globalThis.crypto.subtle.decrypt(
      { name: this.ALGORITHM_NAME, iv: ivBytes as unknown as BufferSource },
      key,
      this.base64ToArrayBuffer(payload.ciphertext)
    );

    return new TextDecoder().decode(decryptedBuffer);
  }

  /** Persists encrypted JSON. Failures are surfaced rather than silently ignored. */
  public static async saveSecureItem(
    key: string,
    data: unknown,
    customSecret: string
  ): Promise<void> {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
    if (!key || typeof key !== 'string') throw new Error('A storage key is required.');

    const jsonStr = JSON.stringify(data);
    if (typeof jsonStr !== 'string') throw new Error('The value is not JSON serializable.');
    const encrypted = await this.encrypt(jsonStr, customSecret);
    localStorage.setItem(key, JSON.stringify(encrypted));
  }

  /** Returns null when an item does not exist; authentication/decryption errors are not hidden. */
  public static async getSecureItem<T>(
    key: string,
    customSecret: string
  ): Promise<T | null> {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
    if (!key || typeof key !== 'string') throw new Error('A storage key is required.');

    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const payload: EncryptedDataPayload = JSON.parse(raw);
    const decryptedStr = await this.decrypt(payload, customSecret);
    return JSON.parse(decryptedStr) as T;
  }

  public static clearSecureItem(key: string): void {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
    if (!key || typeof key !== 'string') throw new Error('A storage key is required.');
    localStorage.removeItem(key);
  }

  private static arrayBufferToBase64(buffer: ArrayBuffer): string {
    return this.uint8ArrayToBase64(new Uint8Array(buffer));
  }

  private static uint8ArrayToBase64(bytes: Uint8Array): string {
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  private static base64ToArrayBuffer(base64: string): ArrayBuffer {
    return this.base64ToUint8Array(base64).buffer as ArrayBuffer;
  }

  private static base64ToUint8Array(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
}
