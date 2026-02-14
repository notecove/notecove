/**
 * Mock for @ffmpeg/ffmpeg library
 * Used in Jest tests to avoid WASM/webpack issues
 */

/* eslint-disable @typescript-eslint/require-await */

export class FFmpeg {
  async load(): Promise<void> {
    // Mock implementation
  }

  async writeFile(_name: string, _data: unknown): Promise<void> {
    // Mock implementation
  }

  async exec(_args: string[]): Promise<void> {
    // Mock implementation
  }

  async readFile(_name: string): Promise<Uint8Array> {
    // Mock implementation - return empty buffer
    return new Uint8Array();
  }

  async deleteFile(_name: string): Promise<void> {
    // Mock implementation
  }
}
