/** Errors thrown by the Sakai layer. `code` is stable for UI mapping; messages are safe to show. */
export class SakaiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** The session is gone: 401/403, or an HTML login page where JSON was expected. */
export class AuthExpiredError extends SakaiError {
  constructor(message = 'Your Sakai session has expired. Please sign in again.') {
    super(message, 'auth_expired');
  }
}

export class InvalidCredentialsError extends SakaiError {
  constructor(readonly detail?: string) {
    super(
      detail ? `Incorrect username or password. (${detail})` : 'Incorrect username or password.',
      'invalid_credentials',
    );
  }
}

/** The password was accepted (the portal shows a signed-in page) but the data API doesn't see the user. */
export class SessionNotRecognizedError extends SakaiError {
  constructor(readonly detail?: string) {
    super(
      `Signed in, but the server's data API did not recognise the session.${detail ? ` (${detail})` : ''}`,
      'session_not_recognized',
    );
  }
}

/** `POST /direct/session` isn't available on this instance (use the browser login instead). */
export class DirectLoginUnavailableError extends SakaiError {
  constructor() {
    super(
      'This server does not support in-app password login. Use browser login instead.',
      'direct_login_unavailable',
    );
  }
}

export class NetworkError extends SakaiError {
  constructor(message = 'Could not reach the server. Check your connection.', code = 'network') {
    super(message, code);
  }
}

export class TimeoutError extends NetworkError {
  constructor() {
    super('The server took too long to respond.', 'timeout');
  }
}

/** The user cancelled a download. */
export class CancelledError extends SakaiError {
  constructor() {
    super('Cancelled.', 'cancelled');
  }
}

export class HttpError extends SakaiError {
  constructor(readonly status: number) {
    super(`The server returned an error (HTTP ${status}).`, 'http');
  }
}

export class ParseError extends SakaiError {
  constructor(message = 'The server sent a response the app could not understand.') {
    super(message, 'parse');
  }
}
