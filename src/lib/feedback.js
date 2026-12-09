import Swal from 'sweetalert2/dist/sweetalert2.esm.js'
import 'sweetalert2/dist/sweetalert2.min.css'

const theme = Swal.mixin({
  theme: 'dark',
  buttonsStyling: false,
  customClass: { popup: 'stockroom-alert' },
})

export async function confirmChange({ title, text, button }, dialog) {
  const result = await theme.fire({
    titleText: title, text, confirmButtonText: button, icon: 'warning',
    showCancelButton: true, focusCancel: true, reverseButtons: true,
    target: dialog ?? document.body, topLayer: Boolean(dialog) && typeof HTMLElement.prototype.showPopover === 'function',
    heightAuto: false, animation: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  })
  return result.isConfirmed
}

export async function confirmSignOut(logout, drawer) {
  const fromDrawer = Boolean(drawer?.open)
  const topLayer = fromDrawer && typeof HTMLElement.prototype.showPopover === 'function'
  const fallback = fromDrawer && !topLayer
  const trigger = fallback ? document.activeElement : null
  if (fallback) drawer.close()
  let signedOut = false
  try {
    const result = await theme.fire({
      titleText: 'Sign out of Stockroom?',
      text: 'You’ll need to sign in again to access your workspace.',
      icon: 'warning',
      confirmButtonText: 'Sign out',
      cancelButtonText: 'Stay signed in',
      customClass: { popup: 'stockroom-alert', actions: 'stockroom-sign-out-actions' },
      showCancelButton: true,
      focusCancel: true,
      reverseButtons: true,
      showLoaderOnConfirm: true,
      allowOutsideClick: false,
      allowEscapeKey: () => !theme.isLoading(),
      keydownListenerCapture: fromDrawer,
      returnFocus: !fallback,
      target: topLayer ? drawer : document.body,
      topLayer,
      heightAuto: false,
      animation: !matchMedia('(prefers-reduced-motion: reduce)').matches,
      preConfirm: async () => {
        try {
          await logout()
          return true
        } catch {
          theme.showValidationMessage('Could not sign out. Please try again.')
          return false
        }
      },
    })
    signedOut = result.isConfirmed
    return signedOut
  } finally {
    if (!signedOut && fallback && drawer.isConnected && !drawer.open) {
      drawer.showModal()
      trigger?.focus()
    }
  }
}

export function savedNotice(message) {
  void theme.fire({
    toast: true, position: 'top-end', icon: 'success', titleText: message,
    showConfirmButton: false, showCloseButton: true, timer: 3500, timerProgressBar: true,
    animation: !matchMedia('(prefers-reduced-motion: reduce)').matches,
    didOpen: popup => {
      popup.addEventListener('mouseenter', Swal.stopTimer)
      popup.addEventListener('mouseleave', Swal.resumeTimer)
    },
  })
}

export function inventorySuccess(action, name) {
  return successConfirmation('Item ' + action, name)
}

export function successConfirmation(title,text) {
  return theme.fire({
    icon: 'success', titleText: title, text, confirmButtonText: 'OK', heightAuto: false,
    animation: !matchMedia('(prefers-reduced-motion: reduce)').matches,
  })
}
