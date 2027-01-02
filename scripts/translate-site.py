#!/usr/bin/env python3
# Fill missing or changed website translations and review them against English.

import argparse
import concurrent.futures
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# The folder of each set of strings, and its lock: the English each translation
# was made from, by language and key, as a hash. A key whose English changed
# since is translated again.
SETS = {
    "site": (ROOT / "src" / "i18n", ROOT / "scripts" / "translate-site.lock.json"),
    "viewer": (ROOT / "viewer" / "src" / "strings", ROOT / "scripts" / "translate-viewer.lock.json"),
}
# The set at work; see `main`.
STRINGS = LOCK = SOURCE = None

# What each file is asking to be written in. Keep in step with
# src/i18n/locales.ts. A file with no language here is refused rather than
# guessed at, since the guess would ship.
LANGUAGES = {
    "ca": "Catalan",
    "cs": "Czech",
    "da": "Danish",
    "de": "German",
    "el": "Greek",
    "es": "Spanish",
    "et": "Estonian",
    "fi": "Finnish",
    "fr": "French",
    "ga": "Irish",
    "hi": "Hindi",
    "hu": "Hungarian",
    "id": "Indonesian",
    "it": "Italian",
    "ja": "Japanese",
    "ko": "Korean",
    "nl": "Dutch",
    "pl": "Polish",
    "pt-br": "Portuguese, as written in Brazil",
    "ro": "Romanian",
    "ru": "Russian",
    "sl": "Slovenian",
    "sv": "Swedish",
    "tr": "Turkish",
    "uk": "Ukrainian",
    "zh-hans": "Chinese, simplified (mainland China)",
    "zh-hant": "Chinese, traditional (Taiwan)",
}

# What people search for in a language, where it is known, for the titles and
# descriptions. Elsewhere the agent goes by what it knows of that language.
SEARCHES = {
    "de": "ODT-Datei öffnen",
    "fr": "ouvrir un fichier ODT",
    "it": "app per aprire file odt",
    "es": "abrir archivos odt en android",
    "ru": "открыть файл odt на андроид",
    "pl": "otworzyć plik odt na telefonie",
    "zh-hant": "開啟 odt 檔",
}

SITE = (
    "opendocument.app, the website of OpenDocument Reader: free Android and iOS apps, "
    "and a web app, that open and edit documents made with LibreOffice and OpenOffice "
    "(ODT, ODS, ODP) and Microsoft Office, and mark up PDFs, entirely on the device. "
    "The site has a homepage, a demo that opens a document in the browser, and the web "
    "app's interface"
)

TRANSLATE_PROMPT = """You are translating {site} into {language}.

Below is the whole English strings file, as JSON grouped by part of the site: `meta` (the page titles and search descriptions), the homepage sections, `notFound` (the 404 page), `viewer` (the document viewer's buttons, tooltips and messages), `shell` (the start screen of the web app) and `web` (the installable web app). Read it for context.

Translate the {count} strings listed under <wanted>. {have}

- write it as a {language} website and app would say it, not as translated English. Use the words {language} speakers see in their own phone's and computer's interface for open, save, edit, search, print, page, document, undo, cancel
- `meta.homeTitle`, `meta.homeDescription`, `meta.tryitTitle` and `meta.tryitDescription` are what a search engine shows. Write them for the words {language} speakers actually type when they want to open or edit an ODT, ODS or ODP file on a phone or in a browser{search}. Not a literal translation of the English: keep what it promises (free, private, offline, Android, iOS, the browser) and keep "OpenDocument Reader" in both titles. A title around 60 characters, a description around 155
- a button label stays a button label: as short as the English
- keep every `{{placeholder}}` exactly as written, untranslated. A value can stand anywhere in the sentence
- keep every tag such as <a>, </a>, <strong>, <brand>, <caret></caret> exactly as written, around the words they belong to in {language}. Write no other markup
- leave product and format names as they are: OpenDocument Reader, LibreOffice, OpenOffice, Microsoft Office, Word, Excel, PowerPoint, iWork, GitHub, Google Play, App Store, F-Droid, Obtainium, Chrome, Edge, Safari, the file extensions such as ODT or DOCX, the package names, and =SUM(B2:B4). Name the keys of a shortcut as keyboards for {language} label them (Ctrl is Strg in German)
- in `viewer.shade…`, `{{hue}}` is one of the `viewer.hue…` words; write the hues in the form that fits there. The result's first letter is capitalised afterwards
- "…" stays "…"

Reply with a JSON object mapping each name under <wanted> to its {language} text, and nothing else. No markdown fence, no commentary.

<english-file>
{english}
</english-file>

<wanted>
{wanted}
</wanted>
{existing}
"""

REVIEW_PROMPT = """You are a {language} speaker going over {site} before it goes live. It has been translated from the English below, and you are the last person to see it.

Change a string when it says something the English does not, when it reads like translated English rather than {language}, or when it is not the word this language's phones and computers use for that thing: a word borrowed as it sounds rather than as it means, English word order carried over, an English word left standing where {language} has an ordinary one, or a term nobody would use for that part of an app. Watch for a label that has quietly become a sentence, and for a button whose text no longer fits on a button. Check that the strings of one part of the site use the same words for the same things.

The `meta` titles and descriptions are for search: they should use what {language} speakers type to find a way to open an ODT file{search}, and are not meant to match the English word for word.

Keep every `{{placeholder}}` and every tag exactly as they are, and the product and format names.

Leave alone a string that is already right. A rewrite that is only different is worse than no rewrite.

Reply with a JSON object holding **every** name below and the text as it should ship - the ones you changed and the ones you did not. Nothing else, no markdown fence.

<english>
{english}
</english>

<translation>
{draft}
</translation>
"""

# What must survive translation untouched: say it in the prompt, then check it.
KEPT = re.compile(
    r"support@opendocument\.app|opendocument\.app|OpenDocument Reader|OpenDocument\.core"
    r"|@opendocument/odr-core|odr-core-android|OdrCoreObjC|MPL-2\.0|GitHub|LibreOffice|OpenOffice"
    r"|=SUM\(B2:B4\)|UTF-8|https?://\S+"
)
PLACEHOLDER = re.compile(r"\{\w+\}")
TAG = re.compile(r"</?\w+>")


def flatten(tree):
    return {f"{section}.{key}": value for section, values in tree.items() for key, value in values.items()}


def nest(flat, order):
    tree = {}
    for key in order:
        if key in flat:
            section, name = key.split(".", 1)
            tree.setdefault(section, {})[name] = flat[key]
    return tree


def digest(text):
    return hashlib.sha1(text.encode("utf-8")).hexdigest()[:12]


def read_translation(language):
    path = STRINGS / f"{language}.json"
    return flatten(json.loads(path.read_text(encoding="utf-8"))) if path.is_file() else {}


def read_lock():
    return json.loads(LOCK.read_text(encoding="utf-8")) if LOCK.is_file() else {}


def write(language, order, values):
    path = STRINGS / f"{language}.json"
    path.write_text(json.dumps(nest(values, order), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return path


def ask(prompt, model):
    result = subprocess.run(
        [
            "claude",
            "--print",
            "--output-format", "text",
            "--model", model,
            "--disallowed-tools", "Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task",
            "--strict-mcp-config",
            "--no-session-persistence",
        ],
        input=prompt,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or f"claude exited {result.returncode}")
    if not result.stdout.strip():
        raise RuntimeError("claude answered with nothing")
    return result.stdout


def problem(key, value, source):
    """What is wrong with one translated string, or None."""
    if not isinstance(value, str) or not value.strip():
        return "came back empty"
    if "\n" in value:
        return "came back as more than one line"
    if sorted(PLACEHOLDER.findall(value)) != sorted(PLACEHOLDER.findall(source)):
        return "lost or changed a {placeholder}"
    if sorted(TAG.findall(value)) != sorted(TAG.findall(source)):
        return "lost or changed a <tag>"
    # The search texts are rewritten for the language, not translated, so only
    # the name has to stay in their titles.
    if key.startswith("meta.") and key != "meta.skipToContent":
        if key.endswith("Title") and "OpenDocument Reader" not in value:
            return "lost 'OpenDocument Reader'"
        return None
    for keep in set(KEPT.findall(source)):
        if keep not in value:
            return f"lost {keep!r}"
    return None


def parse(answer, wanted, english):
    """The strings of an answer that pass, and what is wrong with the rest.
    Raises RuntimeError when the answer is not a JSON object at all."""
    text = answer.strip()
    fence = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if fence:
        text = fence.group(1).strip()
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise RuntimeError("no JSON object in the answer")
    try:
        got = json.loads(text[start : end + 1])
    except json.JSONDecodeError as reason:
        raise RuntimeError(f"the answer is not JSON: {reason}") from reason
    if not isinstance(got, dict):
        raise RuntimeError("the answer is not a JSON object")

    good, wrong = {}, {}
    for key in wanted:
        if key not in got:
            wrong[key] = "was missing from the answer"
            continue
        reason = problem(key, got[key], english[key])
        if reason:
            wrong[key] = reason
        else:
            good[key] = got[key].strip()
    return good, wrong


def produce(build, model, attempts, wanted, english):
    """Asks until every key in `wanted` has a string that passes, asking again
    only for the ones that did not, with what was wrong with them."""
    done, wrong = {}, {}
    for _ in range(attempts):
        todo = [key for key in wanted if key not in done]
        try:
            good, wrong = parse(ask(build(todo, wrong), model), todo, english)
        except RuntimeError as failure:
            wrong = {}
            last = str(failure)
            continue
        done.update(good)
        if len(done) == len(wanted):
            return done
        last = "; ".join(f"{key} {reason}" for key, reason in list(wrong.items())[:5])
    raise RuntimeError(last)


def notes(wrong):
    if not wrong:
        return ""
    return (
        "\n<last-time>\nAn earlier answer got these wrong; mind it this time:\n"
        + "\n".join(f"{key}: {reason}" for key, reason in wrong.items())
        + "\n</last-time>\n"
    )


def search_hint(language):
    found = SEARCHES.get(language)
    return f', such as "{found}"' if found else ""


def translate(language, english, wanted, model, attempts, review):
    have = read_translation(language)
    kept = {key: value for key, value in have.items() if key in english and key not in wanted}
    name = LANGUAGES[language]

    if wanted:
        existing = ""
        if kept:
            existing = (
                f"\n<already-translated>\nThese are already in {name}. "
                "Match their wording and register; do not repeat them in your reply.\n"
                + json.dumps(kept, ensure_ascii=False, indent=1)
                + "\n</already-translated>\n"
            )

        def build(todo, wrong):
            return TRANSLATE_PROMPT.format(
                site=SITE,
                language=name,
                search=search_hint(language),
                count=len(todo),
                have=(
                    f"The other {len(kept)} are already translated and shown at the end."
                    if kept
                    else "Nothing on this site has been translated into it yet."
                ),
                english=SOURCE.read_text(encoding="utf-8"),
                wanted="\n".join(f"{key}: {json.dumps(english[key], ensure_ascii=False)}" for key in todo),
                existing=existing,
            ) + notes(wrong)

        kept.update(produce(build, model, attempts, wanted, english))

    if not review:
        return kept

    # A second reader of the same language, over the whole file: what a first
    # draft gets wrong is not something the draft can see. A string the review
    # breaks keeps the draft's.
    every = [key for key in english if key in kept]
    prompt = REVIEW_PROMPT.format(
        site=SITE,
        language=name,
        search=search_hint(language),
        english=json.dumps({key: english[key] for key in every}, ensure_ascii=False, indent=1),
        draft=json.dumps({key: kept[key] for key in every}, ensure_ascii=False, indent=1),
    )
    for _ in range(attempts):
        try:
            good, _wrong = parse(ask(prompt, model), every, english)
        except RuntimeError:
            continue
        return {key: good.get(key, kept[key]) for key in every}
    # The draft passed its checks, so it ships rather than being lost; run
    # with --all --languages to review it again.
    print(f"{language}: the review never came back, keeping the draft", file=sys.stderr)
    return kept


def main(argv=None):
    parser = argparse.ArgumentParser(description="Translate the site's strings, one agent per language.")
    parser.add_argument("--languages", help="only these, comma separated")
    parser.add_argument(
        "--all", action="store_true", help="translate every string again, not only the missing or changed ones"
    )
    parser.add_argument("--dry-run", action="store_true", help="print what would be written")
    parser.add_argument("--model", default="opus", help="model the agents run on")
    parser.add_argument("--jobs", type=int, default=5, help="languages at once")
    parser.add_argument("--attempts", type=int, default=3, help="tries per language")
    parser.add_argument(
        "--no-review",
        action="store_false",
        dest="review",
        help="take the first draft, without a second reader of that language",
    )
    parser.add_argument("--set", choices=SETS, help="only these strings, not both the site's and the viewer's")
    args = parser.parse_args(argv)
    return max([run(name, args) for name in ([args.set] if args.set else SETS)])


def run(name, args):
    global STRINGS, LOCK, SOURCE
    STRINGS, LOCK = SETS[name]
    SOURCE = STRINGS / "en.json"
    english = flatten(json.loads(SOURCE.read_text(encoding="utf-8")))
    order = list(english)
    print(f"{len(order)} strings in {SOURCE.relative_to(ROOT)}")

    unnamed = sorted(
        path.stem for path in STRINGS.glob("*.json") if path.stem != "en" and path.stem not in LANGUAGES
    )
    if unnamed:
        print(
            f"no language written down for {', '.join(unnamed)}: add it to LANGUAGES in "
            f"{Path(__file__).name} rather than let an agent guess",
            file=sys.stderr,
        )
        return 1

    wanted = list(LANGUAGES)
    if args.languages:
        wanted = [name.strip() for name in args.languages.split(",") if name.strip()]
        unknown = [name for name in wanted if name not in LANGUAGES]
        if unknown:
            print(f"no such language: {', '.join(unknown)}", file=sys.stderr)
            return 1

    lock = read_lock()
    work = {}
    for language in wanted:
        have = read_translation(language)
        made_from = lock.get(language, {})
        if args.all:
            todo = list(order)
        else:
            todo = [
                key for key in order if key not in have or made_from.get(key) != digest(english[key])
            ]
        stale = [key for key in have if key not in english]
        if todo or stale:
            work[language] = todo
        if stale:
            print(f"{language}: dropping {', '.join(stale)}")

    if not work:
        print("every language has every string")
        return 0

    for language, todo in sorted(work.items()):
        print(f"{language:7} {len(order) - len(todo):3}/{len(order)} up to date")

    failed = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.jobs) as pool:
        running = {
            pool.submit(translate, language, english, todo, args.model, args.attempts, args.review): language
            for language, todo in work.items()
        }
        for done in concurrent.futures.as_completed(running):
            language = running[done]
            try:
                values = done.result()
            except (RuntimeError, OSError) as reason:
                failed.append(language)
                print(f"{language}: {reason}", file=sys.stderr)
                continue
            if args.dry_run:
                print(f"\n--- {language} ({len(values)} strings)")
                for key in order:
                    if key in values:
                        print(f"  {key}: {values[key]}")
                continue
            write(language, order, values)
            # Written one language at a time, so a failure elsewhere keeps this one.
            lock = read_lock()
            lock[language] = {key: digest(english[key]) for key in order if key in values}
            LOCK.write_text(json.dumps(lock, indent=1, sort_keys=True) + "\n", encoding="utf-8")
            print(f"{language} done, {len(values)}/{len(order)}")

    if failed:
        print(
            f"\n{len(failed)} came back wrong. Run again with "
            f"--languages {','.join(failed)} to redo only those.",
            file=sys.stderr,
        )
        return 1

    print("\nread the diff before committing it - this is what the site shows")
    return 0


if __name__ == "__main__":
    sys.exit(main())
