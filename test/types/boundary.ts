// A browser path and the same source through a relative import must agree.
import { MAX_FLOORS } from '/shared/hide-floors.js'
import { MAX_FLOORS as shared } from '../../web/shared/hide-floors.js'

const limit: { floors: typeof shared } = { floors: MAX_FLOORS }
export const count: number = limit.floors
