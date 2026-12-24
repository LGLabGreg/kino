<p align="center">
  <a href="https://kinoui.com">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/banner-dark.png">
      <img alt="Kino. The UI library for AI agents. React components, charts, blocks and screens, designed down to the motion, for agents to build with and drive. Beside it, an agent turns off two notification settings a person asked it to." src=".github/banner-light.png" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: MIT" src="https://img.shields.io/badge/licence-MIT-111111?style=flat-square"></a>
  <a href="https://kinoui.com/docs/installation"><img alt="shadcn registry: @kino" src="https://img.shields.io/badge/shadcn%20registry-%40kino-111111?style=flat-square"></a>
  <img alt="React 19" src="https://img.shields.io/badge/React-19-111111?style=flat-square">
  <img alt="Tailwind CSS v4" src="https://img.shields.io/badge/Tailwind%20CSS-v4-111111?style=flat-square">
  <a href="https://kinoui.com/docs/agents"><img alt="MCP server" src="https://img.shields.io/badge/MCP-kinoui.com%2Fmcp-111111?style=flat-square"></a>
  <a href="https://github.com/LGLabGreg/kino/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/LGLabGreg/kino?style=flat-square&color=111111"></a>
</p>

<p align="center">
  <a href="https://kinoui.com"><b>Website</b></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://kinoui.com/docs"><b>Docs</b></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://kinoui.com/docs/components/accordion"><b>Components</b></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://kinoui.com/docs/charts/area-chart"><b>Charts</b></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://kinoui.com/docs/blocks/app-shell"><b>Blocks</b></a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://kinoui.com/docs/agents"><b>Agents</b></a>
</p>

Kino is a React component library with motion at its core. Every component moves on the same timing, so the whole app feels like one product. It installs with the shadcn CLI into a project that uses Tailwind CSS v4, and the code lands in your project, so every line is yours to change. Every docs page comes as Markdown, and an MCP server lets your coding agent find, install and use any component. Once your app runs, an agent on the page can read each Kino control and change it through the component's own API.

This repository holds the source of every free component, chart and block, as the CLI installs it. Each one has a live preview at [kinoui.com](https://kinoui.com).

## Contents

- [Why Kino](#why-kino)
- [Install](#install)
- [Usage](#usage)
- [Motion, density and shape](#motion-density-and-shape)
- [Use it with your coding agent](#use-it-with-your-coding-agent)
- [Let an agent use your app](#let-an-agent-use-your-app)
- [What's in Kino](#whats-in-kino)
- [What's in this repository](#whats-in-this-repository)
- [Changelog](#changelog)
- [Contributing](#contributing)
- [Licence](#licence)

## Why Kino

- **One motion system.** Every movement plays one of seven roles: press, enter, exit, layout, morph, draw and camera. Pick the Calm, Crisp or Lively feel and every component changes pace together.
- **No animation library.** Components move with CSS transitions, mostly on transform and opacity, so a movement keeps running while the page's script is busy, and no motion package lands in your bundle.
- **Every movement can be interrupted.** Close a menu while it opens and it turns back from where it is. Exits are faster than entrances.
- **Reduced motion keeps every state.** When the system asks for less motion, travel and spin go, and every state and announcement stays.
- **Accessible.** Each component follows the WAI-ARIA pattern for its kind of control, works by keyboard, names its controls for screen readers and shows focus in light, dark and high contrast modes. Layouts work right to left.
- **Built for agents.** Markdown docs, `llms.txt` and an MCP server for the agent that writes your app, and an agent bridge for the one that uses it.
- **The code is yours.** The CLI copies each component into `components/kino/`, beside shadcn/ui's `components/ui/`, so Kino never replaces a component you have.

## Install

Kino installs into a React project set up for shadcn/ui: React 19 or later, Tailwind CSS v4, and a `components.json` in the project's root. To start a new project, follow [shadcn's installation guide](https://ui.shadcn.com/docs/installation) for your framework.

Add components by name, several at a time if you like:

```bash
npx shadcn@latest add @kino/button @kino/dialog
```

Kino is in the shadcn CLI's registry index, so `@kino` needs no setup.

Every example on a docs page installs on its own too, as one file of your own. Its name is the page's, then the example's number:

```bash
npx shadcn@latest add @kino/hero-1
```

The command adds:

- The component's file in `components/kino/`.
- The parts it shares with other components, in `lib/`.
- Its npm packages. None of them is an animation library.
- Kino's `theme` item: rules at the end of your global CSS for the feels, the density tokens and the shape tokens.

The [installation guide](https://kinoui.com/docs/installation) says what each command adds, and how to fit blocks into your own layout.

## Usage

Import a component from `components/kino/` and compose its parts:

```tsx
import { Button } from '@/components/kino/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/kino/dialog'
import { Field, FieldLabel } from '@/components/kino/field'
import { Input } from '@/components/kino/input'

export function InviteMember() {
  return (
    <Dialog>
      <DialogTrigger render={<Button />}>Invite member</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invite a member</DialogTitle>
          <DialogDescription>They get an email with a link to join.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field>
            <FieldLabel>Email</FieldLabel>
            <Input type='email' />
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant='outline' />}>Cancel</DialogClose>
          <DialogClose render={<Button />}>Send invite</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
```

Each component's page has its examples with their full code, every part and prop, and the files its command adds, such as [Dialog](https://kinoui.com/docs/components/dialog).

## Motion, density and shape

Three attributes set how the whole app moves and fits. Put them on `<html>`, or on any element to change one part of the app:

```tsx
<html lang='en' data-feel='lively' data-density='snug' data-shape='round'>
```

- [`data-feel`](https://kinoui.com/docs/motion): `calm`, `crisp` (the default) or `lively`, which times every movement.
- [`data-density`](https://kinoui.com/docs/density): `snug`, `balanced` or `airy`, which sets how much room controls, rows and surfaces take.
- [`data-shape`](https://kinoui.com/docs/shape): `standard` or `round`, which turns controls into pills and softens the corners of surfaces.

To try them first, open Customise in the header of [kinoui.com](https://kinoui.com). It changes every preview on the site, and Copy setup gives you the lines for your project.

## Use it with your coding agent

Connect Kino's MCP server once, and your agent can search Kino, read a page, get an example's code and check the UI code it writes against Kino's motion and focus rules. It needs no key.

```bash
claude mcp add --transport http kino https://kinoui.com/mcp
```

```bash
codex mcp add kino --url https://kinoui.com/mcp
```

In Cursor (`.cursor/mcp.json`) and other clients, add `{ "mcpServers": { "kino": { "url": "https://kinoui.com/mcp" } } }`. Then ask in plain words, such as "Add a Kino date picker that picks a range".

Without the server:

- Every docs page has a Markdown copy at the same address with `.md` on the end, such as [`kinoui.com/docs/components/dialog.md`](https://kinoui.com/docs/components/dialog.md).
- [`llms.txt`](https://kinoui.com/llms.txt) lists every page, and [`llms-full.txt`](https://kinoui.com/llms-full.txt) holds every page in one file.
- `npx shadcn@latest search @kino -q "date picker"` searches from the command line.

[Agents](https://kinoui.com/docs/agents) covers each of these, and the lines to paste into your project's `AGENTS.md` or `CLAUDE.md`.

## Let an agent use your app

The agent bridge lets an AI agent in your app read each Kino control on the page, by the name a screen reader hears, with its state and what it can do. It changes a control through the component's own API, the way a person's click or key would, so it takes no screenshots and simulates no pointer. A control you mark as one that deletes, pays or sends asks a person first.

```bash
npx shadcn@latest add @kino/agent
```

[Agent bridge](https://kinoui.com/docs/agent-bridge) shows how to render it and hand its tools to your model.

## What's in Kino

- **[Components](https://kinoui.com/docs/components/accordion)** for the everyday parts of an app: buttons, menus and dialogs, forms and fields, dates, tables, toasts and a sidebar.
- **[Charts](https://kinoui.com/docs/charts/area-chart)** that redraw from one value to the next: area, bar, line, donut, funnel, heatmap, Sankey, treemap and more.
- **[Blocks](https://kinoui.com/docs/blocks/app-shell)**, whole sections built from the components, such as a hero, pricing, a sign-in, a settings page and an app shell. A block fills the width of whatever holds it, so it fits a page, a column or a dialog.
- **[Pro](https://kinoui.com/pricing)** adds [screens](https://kinoui.com/docs/screens), blocks and components for AI and agents, analytics, billing, settings and more. Their pages and previews are public on kinoui.com, and their code comes with a licence, so it isn't in this repository.

## What's in this repository

The source of every free item, as Kino's registry builds it. The CLI rewrites its imports and icons for your project when it installs it, and adds the global CSS each one needs.

- `registry/components/kino/`: the components and charts, and the blocks in folders of their own.
- `registry/lib/`: the parts they share, such as the motion tokens.

## Changelog

[CHANGELOG.md](CHANGELOG.md) lists the changes that need you to act, such as a renamed item or part.

## Contributing

This repository is published from Kino's own, so pull requests can't be merged here. To report a bug or ask for a component, [open an issue](https://github.com/LGLabGreg/kino/issues).

## Licence

[MIT](LICENSE)
