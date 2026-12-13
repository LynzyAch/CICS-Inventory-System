const services = {
  recovery: [import.meta.env.VITE_EMAILJS_RECOVERY_SERVICE, import.meta.env.VITE_EMAILJS_RECOVERY_TEMPLATE],
  contact: [import.meta.env.VITE_EMAILJS_CONTACT_SERVICE, import.meta.env.VITE_EMAILJS_CONTACT_TEMPLATE],
}

export async function sendSupportEmail(kind, fields) {
  const [service, template] = services[kind]
  const publicKey = import.meta.env.VITE_EMAILJS_PUBLIC_KEY
  if (!service || !template || !publicKey) throw new Error('Email support is currently unavailable.')
  const email = fields.email.trim()
  const params = kind === 'recovery'
    ? { name: email, reply_to: email, issue_category: 'Password recovery', message: 'Please verify this request and send a Stockroom password reset code to the registered email address.', image_url: '' }
    : { name: fields.name.trim(), email, reply_to: email, subject: fields.subject.trim(), message: fields.message.trim(), time: new Date().toISOString() }
  if (Object.entries(params).some(([key, value]) => key !== 'image_url' && !value)) throw new Error('Please complete every field.')
  let response
  try {
    response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ service_id: service, template_id: template, user_id: publicKey, template_params: params }),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Error('Could not confirm delivery. Check your connection and try again later.')
  }
  if (!response.ok) throw new Error(response.status === 429 ? 'Too many messages. Please wait before trying again.' : 'Email delivery failed. Please try again later.')
}
