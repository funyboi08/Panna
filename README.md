# Panna

A calm, paper-like reader and handwriting notebook for Android tablets, Android phones and Macs. Read your own PDF and EPUB books, or pick from more than 78,000 free ones. Everything stays on your device.

**[Download the latest version](../../releases/latest)** · [Watch the video](https://funyboi08.github.io/Panna/panna.mp4) · [Update notes](CHANGELOG.md)

**Needs:** Android 8 or newer, or a Mac with Apple silicon and macOS 13 or newer.

[![Watch the video: handwriting turning into neat letters in Panna](docs/video.jpg)](https://funyboi08.github.io/Panna/panna.mp4)

*Panna* (पन्ना) means both "page" and "emerald". The folded green corner is your bookmark.

## What it does

| You want | In Panna |
| --- | --- |
| Pages that are easy on the eyes | Four papers (grey, white, sepia, night), three typefaces, and your own text size, spacing and margins |
| Your own books | PDF and EPUB, with search, contents, bookmarks and notes |
| Free books | 78,572 from Project Gutenberg and 84 textbooks from OpenStax. Tap Get, then read offline |
| To mark a page | A pencil, highlighter and eraser that pull out beside every page |
| Not to turn or mark a page by accident | A hand tool that only turns pages, and a lock that keeps the page where it is |
| To write by hand | Notebooks with six pens and a highlighter, and squared, lined, dotted or plain paper |
| Handwriting that is easy to read later | Each word turns into neat letters when you start the next one, in six styles. Tap a word to correct it or get your own writing back |
| A proper book on a phone | Pages laid out like a printed book. Turn the phone sideways for two pages |
| To keep your things safe | Backup and restore in one file. No account, no ads, no tracking |

| | |
| --- | --- |
| ![Two phones showing a book upright and sideways](docs/phone.jpg) | ![A book open in Panna, with one line highlighted](docs/marks.jpg) |
| ![The free book list](docs/library.jpg) | ![A book on night paper with larger text](docs/papers.jpg) |

## Install

**Android tablet or phone**

1. Download `Panna-…-android.apk` from the [latest version](../../releases/latest).
2. Open it. If Android asks, allow your browser to install apps, then go back and press **Install**.

**Mac**

1. Download `Panna-…-mac-apple-silicon.dmg`, open it and drag Panna into Applications.
2. Open Panna. The first time, macOS says it can't check the app, because Panna is not registered with Apple.
3. Press **Done**, open **System Settings > Privacy & Security**, scroll down and press **Open Anyway**.

To check a download, compare it with `SHA256SUMS.txt` in the same release.

## Your privacy

There is no Panna account and no Panna server. Books, notes and settings stay on your device. Panna goes online only for the free-book list and when you tap Get.

Handwriting is read on the device:

| Device | Read by | What to know |
| --- | --- | --- |
| Android | Google ML Kit Digital Ink | Downloads an English model once, about 20 MB, then works offline. Your writing is not sent, but Google's library sends Google basic usage numbers such as the device model. Panna says so before you switch it on. |
| Mac | Apple Vision, part of macOS | Nothing is sent. |

## What it can't do yet

- Neat handwriting is English only, and it can misread a word.
- Notes and places in books are not shared between devices. Use backup and restore to move them.
- No Windows, iPhone or Intel Mac version. No MOBI or copy-protected books.
- Panna does not update itself. New versions are on the [releases page](../../releases).

## Build it yourself

Needs Node 22 or newer. The Android app also needs a Java 17+ JDK and the Android SDK. The Mac app needs Xcode's command-line tools.

| Command | What it does |
| --- | --- |
| `npm install` | Gets the parts, once |
| `npm run dev` | Runs the screens in a browser while you change them |
| `npm test` | Checks the rules, then every main journey in a real browser |
| `npm run release` | Tests, makes both apps and the DMG, and tests the Mac app. Stops at the first failure |
| `npm run share` | Lets a device on the same Wi-Fi install the APK you made |
| `python3 tools/catalogue.py` | Refreshes the free-book list |

`npm run release` signs the APK with your computer's own `~/.android/debug.keystore`. Android only updates an app signed with the same key, so your own build can't replace a downloaded one without removing it first. Make a backup in Panna before that. Never put your key in the repository.

| Folder | What is in it |
| --- | --- |
| `src/core` | Saving, books, backup, store list, downloads, problem report |
| `src/reader` | EPUB and PDF pages, highlights, zoom |
| `src/ink` | Pens, erasing, palm rules, handwriting to neat letters |
| `src/screens`, `src/ui`, `src/styles` | The screens |
| `android`, `electron` | The Android and Mac shells |
| `tests` | Automatic tests |

Found a problem, or want something? [Open an issue](../../issues). Settings > Problem report shows what went wrong; it is never sent by itself.

## Licence

Copyright 2026 funyboi08. Panna is open source under the [Apache License 2.0](LICENSE). You may use, change and share it, also in paid products, if you keep the [licence](LICENSE) and [notice](NOTICE).

Fonts, libraries and word lists by others keep their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The handwriting reader inside the APK is Google's and is not open source. Panna is not made or endorsed by Project Gutenberg, OpenStax, Google or Apple.
