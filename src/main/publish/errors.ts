import { CANCELLED_ERROR } from '@shared/types'

export type PublishErrorCode =
  | 'browser-not-found'
  | 'profile-locked'
  | 'login-expired'
  | 'flow-failed'
  | 'cancelled'

export class PublishError extends Error {
  readonly code: PublishErrorCode

  constructor(message: string, code: PublishErrorCode = 'flow-failed') {
    super(message)
    this.name = 'PublishError'
    this.code = code
  }
}

export function isCancelled(error: unknown): boolean {
  return error instanceof Error && error.message === CANCELLED_ERROR
}

export function cancelledError(): Error {
  return new Error(CANCELLED_ERROR)
}
