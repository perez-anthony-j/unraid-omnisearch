# Changelog

Versions are release dates (`YYYY.MM.DD`, with a letter for a second release on one day): Unraid compares
plugin versions as text. Each release's section becomes its change notes in Unraid's plugin manager.

## 2026.12.28

- Containers of the same Compose stack are together in the results, below the name of the stack, for example
  "Compose › media". Search for that name to find them. This also works for stacks that Compose Manager does not have,
  for example those of Dockge.
- Containers without an icon show the Docker icon, not a question mark.
- In the search box, the icons of pages all have the same size and color. The webGui does not change.
- Auto Start is saved on the page of the original Compose Manager that Edit YAML and Edit ENV open.
- Added Edit for containers that have an Unraid template.
- Added Edit YAML and Edit ENV for containers of a Compose Manager stack. They open the file in the editor of
  Compose Manager.
- The search list updates faster.
- Moving over the results with the pointer or the arrow keys is faster.
- The page behind the search box is darker and has a stronger blur.
- New setting: Background blur. Select No if the search box is slow, for example if the browser does not use the graphics card.
- Added the setting Replace the Unraid search. If you select Yes, the search icon of Unraid and Ctrl+K (Cmd+K on a Mac)
  open Omnisearch. The default is No.
- Added the settings on the webGui pages to the search, for example "Docker PID Limit". Select one to go to it on its
  page. Omnisearch opens the correct tab and collapsed sections, and marks the setting.
- Settings of the same page are together in the results, below the page.
- If a page hides the selected setting, for example because its advanced view is off, a notice says where the setting is.
- The names of network interface pages show correctly, for example "Interface eth0" and not "_(Interface)_ eth0".

## 2026.12.26

- Added a search button for phones and tablets, next to the Back To Top arrow. To hide it, use Mobile search
  button on the settings page.
- On phones: the first tap on a result selects it and shows its actions, the actions use the full width of the
  row, and the keyboard hints do not show.
- On phones: the search box is at the top of the screen and stays above the on-screen keyboard.

## 2026.12.20

- INTERNAL: Add screenshots to the Community Applications entry.
- Fixed: the rows in Display order on the settings page were not aligned.
- The plugin's update address uses the new GitHub account name. No change to the plugin.
- The support link on the Plugins page opens the support thread on the Unraid forums.

## 2026.12.15

- Internal: moved the Community Applications listing file to `plugins/`. No change to the plugin.

## 2026.12.14

- Added change workflow for automating releases and changelogs.
- Added missing PluginAuthor

## 2026.12.11a

- Fixed: the Plugins page was blurred and could not be clicked. The search box used the id that Unraid gives
  to the plugin's row on that page.
- The Plugins page shows a description of Omnisearch and a link to its support page.
- The result of an action shows in a bar with an icon: green when it worked, orange for a warning, red
  for an error. A message that the action worked goes away after 5 seconds; warnings and errors stay.
- Fixed: while a VM ignored Stop (Unraid waits up to 30 seconds), Force stop did nothing and the "Wait"
  message went away. Force stop now works at once, and the message stays until the result.
- Stop and Force stop ask in their row instead of a browser dialog: the row turns into the question.
  Push Enter (or click the action's button) to continue; push Esc (or click ×) to cancel.

## 2026.12.11

Initial release. Installs on Unraid 7.0.0 or later; tested on Unraid 7.3.4. Bug reports are accepted for 7.3.4 and later.

- Global search on every webGui page: push Ctrl+Space to open a search box, type, and push Enter.
- Searches Docker containers, VMs, user shares, array disks and pools, users, and webGui pages. A translated page
  is also found by its English name. Pages that Unraid hides from its menu are not found.
- Container actions from the search box: Open WebUI, Logs, Console, Start, and Stop.
- VM actions: Console, Start, Start with console, Stop, Force stop, Resume (a paused VM), and Edit.
- Shares and disks: open the settings or device page, or browse the files. Users: open the Edit User page.
- Favorites: click the star on a result. Push Alt+↑ or Alt+↓ to move a favorite. Favorites are saved on the
  flash drive, so all browsers show the same list. The first list comes from Unraid's Favorites tab.
- Recent: the last 5 items that you opened, saved in the browser.
- Settings (Settings → User Utilities → Omnisearch): the keyboard shortcut, with warnings for shortcuts that
  replace a browser or Unraid function; which lists show when the search box is empty, and their order.
- The search box opens at once from a browser cache, and gets the current data in the background.
- Colors follow the Unraid theme (white, black, azure, and gray).
- Ready for translation.
