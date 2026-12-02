import { Action } from '@stacksjs/actions/runtime'
import { schema } from '@stacksjs/validation/runtime'
import { rateLimit } from '@stacksjs/router'
import { InvalidEmailError, subscribeToLaunchpad } from '../Services/launchpad-subscriptions'

export default new Action({
  name: 'Subscribe to Scout updates',
  description: 'Join the native Scout subscriber list without altering other subscriptions.',
  method: 'POST',
  validations: { email: { rule: schema.string().email().max(255) } },
  async handle(request) {
    await rateLimit('launchpad-subscribe', 10).per('minute')
    const email = request.get('email')
    if (typeof email !== 'string') return Response.json({ success: false, message: 'A valid email is required' }, { status: 422 })
    try { await subscribeToLaunchpad(email) }
    catch (reason) {
      if (reason instanceof InvalidEmailError) return Response.json({ success: false, message: reason.message }, { status: 422 })
      throw reason
    }
    // Neither subscriber identity nor unsubscribe tokens belong in the public response.
    return { success: true, message: 'You’re subscribed to Scout updates.' }
  },
})
