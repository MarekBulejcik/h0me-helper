# Essentials helper

Connects this Home Assistant to H0me with **one connection out**. Nothing on the internet can
connect in: no tunnel, no open ports, no domain.

## What it does
- Signs in to Home Assistant locally as a **limited (non-admin) user**, with that user's token.
- Watches only the devices in its **Devices** list and sends their states to H0me.
- Keeps one encrypted connection to H0me open, showing the shared secret. H0me notices at once
  when it's gone ("Home offline since …").
- Does the actions H0me asks for, **only** if they're on this helper's own list: the device must
  be in **Devices**, and the action one of the safe ones (lights: on, off, brightness; outlets and
  humidifier: on, off; scenes: on; AC: on, off, 16–30 °C; the room’s Set Scene script: only its five
  scene names). At most 30 a minute. Everything else is refused and shows in the Log tab.

## Approving your phone (Essentials keys)
1. In the House app: Settings → This phone's key → Set up. It shows a code like `K7Q-4MP`.
2. In Home Assistant open **Essentials keys** in the sidebar (or this app's page → Open web UI).
3. Approve the waiting phone with the **same code**. Decline anything else.

From then on only that phone's signed orders are done. Remove a phone there if it's lost.

## Kill switch
Settings → Devices & services → Helpers → Create helper → Toggle, named **H0me cut off**
(`input_boolean.h0me_cut_off`). On = H0me is cut off: the helper disconnects and ignores it.

## Home / away (the House app's Location)

The House app can tell Home Assistant where the phone is, instead of the Home Assistant phone app.
In the House app: Settings → Location, follow the steps, and tap **Matches** only when the **Pi code**
there is the same as on the Essentials keys page. The helper then keeps these up to date:

- `device_tracker.h0me_phone`: `home`, `not_home` or the name of a place made in the app;
- `input_text.h0me_phone_wifi`: the Wi-Fi's name, or `<not connected>`;
- `input_text.h0me_phone_charger`: `none`, `ac`, `usb` or `wireless`.

Add the two text helpers to configuration.yaml (`input_text:` → `h0me_phone_wifi` with `max: 64`,
`h0me_phone_charger` with `max: 16`). The reports are locked with a key made on the Pi
(`/data/box.json`): H0me only carries them and can't read them. Places stay on the phone.

## Settings (Configuration tab)
| Setting | What to put in |
|---|---|
| H0me address | Leave as it is. |
| H0me secret | The long random secret. The very same one you typed into Cloudflare. |
| Home Assistant address | Leave as it is. |
| Home Assistant token | A long-lived token of the user "H0me helper" (not an admin). |
| Devices | The entity ids H0me may see, e.g. `light.main_lights`. |

The tokens stay on the Pi. The Log tab never shows them.
