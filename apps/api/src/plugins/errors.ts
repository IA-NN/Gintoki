/** Error dengan status HTTP. Dilempar dari services, diubah jadi respons oleh server. */
export class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code = "error",
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} tidak ditemukan`, "not_found");
export const forbidden = (msg = "Kamu tidak punya akses") => new HttpError(403, msg, "forbidden");
export const conflict = (msg: string) => new HttpError(409, msg, "conflict");
export const badRequest = (msg: string) => new HttpError(400, msg, "bad_request");
