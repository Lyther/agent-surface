"""Decide which installed skills a host loaded in one attempt.

Hosts open every installed SKILL.md at startup to build their skill catalogue (OpenCode once per
file, Droid three times), so a file-open audit alone cannot tell a load from that scan. The rule is
therefore taken from the host's own execution record, and the audit only confirms it:

- A load is a tool call that names an installed skill (OpenCode `skill`, Droid and Claude Code `Skill`), or a read-class tool
  call or shell/exec command (including Codex `exec_command`) whose target resolves to an installed `<skill>/SKILL.md`. A Droid `Script` call counts as
  the `tools.<Name>({...})` calls its JavaScript makes, labelled `Script: <Name>`. Installed means listed in
  the attempt's `arm-skills.txt`; `~`, `$HOME` and relative paths are resolved first (a relative path against
  the call's working directory when the host records one, or a single leading `cd DIR &&`). A path that cannot
  be resolved counts only when the audit shows the installed file opened after the scan.
- A skill-tool call naming a skill that is not installed is a `failed_lookups` entry, not a load.
- Any other `SKILL.md` read (for example `/app/skills/dev-fix/SKILL.md` in a workspace that carries the
  repository) is a `workspace_skill_reads` entry: an exposure covariate, never a load.
- The audit counts opens after the startup scan ends (`startup_end`). It cannot see every mechanism: hosts with a skill tool
  serve a skill-tool load from the body cached at startup, so it only confirms loads made by reading the file
  (and, for OpenCode's skill tool, the skill's directory listing). `verdict` lists each disagreement with its cause.
"""

from __future__ import annotations

import json
import os
import re
import shlex
from datetime import datetime
from pathlib import Path

HOME = "/root"
# More unmatched audit opens than this in one attempt are a rescan of the whole catalogue.
RESCAN_MIN = 5

# Tool names that load a skill by name, per host, and the parameter that carries the name.
SKILL_TOOLS = {"opencode": {"skill": "name"}, "droid": {"Skill": "skill"}, "claude-code": {"Skill": "skill"}, "codex": {}}
# Tools that read a file by path (the path parameter differs by host).
READ_TOOLS = {"opencode": {"read": "filePath"}, "droid": {"Read": "file_path"}, "claude-code": {"Read": "file_path"}, "codex": {}}
# A command-line token ending in SKILL.md (quotes, redirects and separators end a token).
SKILL_TOKEN = re.compile(r"[^\s'\"=;|&<>()]*SKILL\.md\b")
# Droid's Script tool runs model-written JavaScript that calls other tools as `tools.<Name>({...})` (GPT models route
# most calls through it), and its recorded result is not the calls' output, so the script text is the evidence. Only
# string-literal arguments are read: a name or path held in a variable stays unresolved.
SCRIPT_CALL = re.compile(r"tools\.([A-Za-z_]\w*)\s*\(")
SCRIPT_HEREDOC = re.compile(r"[ \t]*//[ \t]*@input:[ \t]*[A-Za-z_]\w*[ \t]*<<[ \t]*(['\"]?)([A-Za-z_]\w*)\1[ \t]*\r?(?:\n|$)")
SCRIPT_FIELD = re.compile(r"""["']?([A-Za-z_]\w*)["']?\s*:\s*("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|\$(?!\{)|[^`\\$])*`)""")
REGEX_KEYWORDS = frozenset({
    "return", "throw", "case", "delete", "void", "typeof", "in", "instanceof",
    "new", "of", "await", "yield", "do", "else",
})
CONTROL_PARENS = frozenset({"if", "while", "for", "with"})


def _json_lines(path: Path):
    for line in path.read_text(errors="replace").splitlines():
        try:
            yield json.loads(line)
        except ValueError:
            continue


def _epoch(stamp: str) -> float:
    return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()


def _codex_params(arguments) -> dict:
    """Codex's shell tool arguments are a JSON string; `command` may be a list (argv) or `cmd` a string."""
    try:
        params = json.loads(arguments) if isinstance(arguments, str) else dict(arguments or {})
    except ValueError:
        return {}
    command = params.get("command", params.get("cmd", params.get("chars")))
    if isinstance(command, list):
        command = " ".join(str(part) for part in command)
    if isinstance(command, str):
        params["command"] = command
    return params


def _js_string(literal: str) -> str | None:
    """The value of a JavaScript string literal without interpolation, or None when an escape has no JSON equivalent."""
    quote, body = literal[0], literal[1:-1]
    if quote != '"':
        body = body.replace("\\" + quote, quote).replace('"', '\\"')
    try:
        return json.loads('"' + body.replace("\\'", "'").replace("\n", "\\n").replace("\t", "\\t") + '"')
    except ValueError:
        return None


def _skip_quoted(script: str, i: int) -> int:
    quote, n = script[i], len(script)
    i += 1
    while i < n:
        ch = script[i]
        if ch == "\\":
            i += 2
        elif ch == quote:
            return i + 1
        else:
            i += 1
    return n


def _after_heredoc(script: str, pos: int, delim: str) -> int:
    n = len(script)
    while pos < n:
        nl = script.find("\n", pos)
        line_end = nl + 1 if nl != -1 else n
        if script[pos:line_end].rstrip("\r\n") == delim:
            return line_end
        pos = line_end
    return n


def _skip_regex(script: str, i: int) -> int | None:
    j, in_class, n = i + 1, False, len(script)
    while j < n:
        ch = script[j]
        if ch in "\r\n":
            return None
        if ch == "\\":
            if j + 1 >= n or script[j + 1] in "\r\n":
                return None
            j += 2
            continue
        if ch == "[":
            in_class = True
        elif ch == "]":
            in_class = False
        elif ch == "/" and not in_class:
            j += 1
            while j < n and script[j].isascii() and script[j].isalpha():
                j += 1
            return j
        j += 1
    return None


def _scan_code(script: str, start: int = 0):
    """Yield `(pos, token)` for delimiters and top-level `tools.<Name>(` starts, skipping heredocs, comments, strings, templates, and regexes."""
    in_template, braces, parens = False, [], []
    regex_ok, prev_dot, last_kw = True, False, ""
    i, n = start, len(script)
    while i < n:
        ch = script[i]
        if in_template:
            if ch == "\\":
                i += 2
            elif ch == "`":
                i += 1
                in_template = regex_ok = prev_dot = False
                last_kw = ""
            elif script.startswith("${", i):
                braces.append("${")
                yield i, "${"
                i += 2
                in_template, regex_ok, prev_dot, last_kw = False, True, False, ""
            else:
                i += 1
            continue
        if (i == 0 or script[i - 1] == "\n") and (heredoc := SCRIPT_HEREDOC.match(script, i)):
            i = _after_heredoc(script, heredoc.end(), heredoc.group(2))
            continue
        if ch.isspace():
            i += 1
            continue
        if script.startswith("//", i):
            nl = script.find("\n", i + 2)
            i = nl + 1 if nl != -1 else n
            continue
        if script.startswith("/*", i):
            end = script.find("*/", i + 2)
            i = end + 2 if end != -1 else n
            continue
        if ch in "'\"":
            i = _skip_quoted(script, i)
            regex_ok = prev_dot = False
            last_kw = ""
            continue
        if ch == "`":
            i += 1
            in_template, prev_dot, last_kw = True, False, ""
            continue
        if ch == "/" and regex_ok and (nxt := _skip_regex(script, i)) is not None:
            i = nxt
            regex_ok = prev_dot = False
            last_kw = ""
            continue
        if ch.isalpha() or ch in "_$":
            if not prev_dot and (match := SCRIPT_CALL.match(script, i)):
                yield i, "call"
                parens.append(False)
                yield match.end() - 1, "("
                i = match.end()
                regex_ok, prev_dot, last_kw = True, False, ""
                continue
            j = i + 1
            while j < n and (script[j].isalnum() or script[j] in "_$"):
                j += 1
            ident = script[i:j]
            regex_ok = (not prev_dot) and (ident in REGEX_KEYWORDS)
            last_kw = ident if not prev_dot else ""
            prev_dot = False
            i = j
            continue
        if ch.isdigit():
            j = i + 1
            while j < n and (script[j].isalnum() or script[j] in "._"):
                j += 1
            regex_ok = prev_dot = False
            last_kw = ""
            i = j
            continue
        if script.startswith("...", i):
            i += 3
            regex_ok, prev_dot, last_kw = True, False, ""
            continue
        if script.startswith(("++", "--"), i):
            i += 2
            regex_ok = prev_dot = False
            last_kw = ""
            continue
        if ch == "(":
            parens.append(last_kw in CONTROL_PARENS)
            yield i, "("
            regex_ok, prev_dot, last_kw = True, False, ""
        elif ch == ")":
            yield i, ")"
            regex_ok = parens.pop() if parens else False
            prev_dot = False
            last_kw = ""
        elif ch == "[":
            yield i, "["
            regex_ok, prev_dot, last_kw = True, False, ""
        elif ch == "]":
            yield i, "]"
            regex_ok = prev_dot = False
            last_kw = ""
        elif ch == "{":
            braces.append("{")
            yield i, "{"
            regex_ok, prev_dot, last_kw = True, False, ""
        elif ch == "}":
            yield i, "}"
            if braces and braces.pop() == "${":
                in_template = True
            else:
                regex_ok = True
            prev_dot, last_kw = False, ""
        elif ch == ".":
            regex_ok, prev_dot, last_kw = False, True, ""
        else:
            regex_ok, prev_dot, last_kw = True, False, ""
        i += 1


def _argument(script: str, start: int) -> str:
    """The text from `start` to the parenthesis that closes the call opened just before it, skipping heredocs, comments, strings, and regexes."""
    depth = 1
    for pos, kind in _scan_code(script, start):
        if kind in ("(", "[", "{", "${"):
            depth += 1
        elif kind in (")", "]", "}"):
            depth -= 1
            if depth == 0:
                return script[start:pos]
    return script[start:]


def _script_calls(script) -> list[dict]:
    """The `tools.<Name>(...)` calls in a Droid Script's code (ignoring heredocs, comments, strings, and regexes), each with its string-literal arguments."""
    if not isinstance(script, str):
        return []
    calls = []
    for pos, kind in _scan_code(script):
        if kind == "call":
            match = SCRIPT_CALL.match(script, pos)
            fields = SCRIPT_FIELD.findall(_argument(script, match.end()))
            calls.append({"tool": match.group(1), "params": {key: value for key, literal in fields if (value := _js_string(literal)) is not None}})
    return calls


def tool_calls(attempt: Path, host: str) -> list[dict]:
    """Normalised tool calls from the host's record: {ts (epoch seconds), tool, params}.

    A Droid `Script` or Codex 0.173+ `exec` custom tool call is replaced by the `tools.<Name>(...)` calls its
    script makes, each marked `via: "Script"` / `via: "exec"`; a script with no parsed tool calls stays one call.
    """
    calls = []
    if host == "opencode":
        for log in attempt.rglob("opencode.txt"):
            for event in _json_lines(log):
                part = event.get("part") or {}
                if event.get("type") == "tool_use" and part.get("type") == "tool":
                    calls.append({"ts": event["timestamp"] / 1000, "tool": part.get("tool"), "params": (part.get("state") or {}).get("input") or {}})
    elif host == "droid":
        for log in attempt.rglob("droid.jsonl"):
            for event in _json_lines(log):
                if event.get("type") == "tool_call":
                    ts, tool, params = event["timestamp"] / 1000, event.get("toolName"), event.get("parameters") or {}
                    nested = _script_calls(params.get("script")) if tool == "Script" else []
                    calls += [{"ts": ts, **call, "via": "Script"} for call in nested] or [{"ts": ts, "tool": tool, "params": params}]
    elif host == "claude-code":
        for log in attempt.rglob("claude.jsonl"):
            for event in _json_lines(log):
                if event.get("type") == "assistant" and event.get("timestamp"):
                    for block in (event.get("message") or {}).get("content") or []:
                        if isinstance(block, dict) and block.get("type") == "tool_use":
                            calls.append({"ts": _epoch(event["timestamp"]), "tool": block.get("name"), "params": block.get("input") or {}})
    else:  # codex: the rollout files hold the model's calls with timestamps
        for log in attempt.rglob("rollout-*.jsonl"):
            for event in _json_lines(log):
                payload = event.get("payload") or {}
                ptype = payload.get("type")
                if event.get("type") == "response_item" and ptype == "function_call":
                    calls.append({"ts": _epoch(event["timestamp"]), "tool": payload.get("name"), "params": _codex_params(payload.get("arguments"))})
                elif event.get("type") == "response_item" and ptype == "custom_tool_call":
                    ts, tool, raw_input = _epoch(event["timestamp"]), payload.get("name"), payload.get("input")
                    nested = _script_calls(raw_input) if tool == "exec" else []
                    calls += (
                        [{"ts": ts, "tool": call["tool"], "params": _codex_params(call["params"]), "via": "exec"} for call in nested]
                        or [{"ts": ts, "tool": tool, "params": _codex_params(raw_input)}]
                    )
    return sorted(calls, key=lambda c: c["ts"])


def _events(attempt: Path, host: str) -> list[dict]:
    name = "opencode.txt" if host == "opencode" else "droid.jsonl" if host == "droid" else "claude.jsonl"
    return [e for log in attempt.rglob(name) for e in _json_lines(log)]


def startup_end(attempt: Path, host: str) -> float | None:
    """Epoch seconds after which a SKILL.md open is no longer the catalogue scan.

    OpenCode finishes its scan about two seconds before its first model event, and its tool events are
    stamped on completion, so the first event of any kind is the anchor. For every other host the anchor is the
    first tool call, which is stamped when issued: Droid's scan ends within 0.1 s of its first reasoning event,
    and Claude Code and Codex read their skills before the first request.
    """
    if host == "opencode":
        stamps = [e["timestamp"] / 1000 for e in _events(attempt, host) if "timestamp" in e]
        return min(stamps) if stamps else None
    calls = tool_calls(attempt, host)
    return calls[0]["ts"] if calls else None


def session_cwd(attempt: Path, host: str) -> str | None:
    """The working directory the host records (Droid and Claude Code in the init event, Codex in the turn context); OpenCode records none."""
    if host in ("droid", "claude-code"):
        for event in _events(attempt, host):
            if event.get("type") == "system" and event.get("cwd"):
                return event["cwd"]
    if host == "codex":
        for log in attempt.rglob("rollout-*.jsonl"):
            for event in _json_lines(log):
                if event.get("type") == "turn_context" and (event.get("payload") or {}).get("cwd"):
                    return event["payload"]["cwd"]
    return None


def attempt_home(attempt: Path) -> str:
    """Resolve the container HOME directory recorded for `attempt`, inferred from opens, or `/root`."""
    for log in sorted(attempt.rglob("arm-home.txt")):
        value = log.read_text(errors="replace").strip()
        if value:
            return value.rstrip("/") or "/"
    rels = [
        line.strip().lstrip("/")
        for log in sorted(attempt.rglob("arm-skills.txt"))
        for line in log.read_text(errors="replace").splitlines()
        if line.strip()
    ]
    if rels:
        for _, directory, is_file in audit_events(attempt):
            if not is_file:
                continue
            opened = f"{directory}/SKILL.md"
            for rel in rels:
                suffix = f"/{rel}"
                if opened.endswith(suffix):
                    return opened[: -len(suffix)] or "/"
    return HOME


def installed_files(attempt: Path, home: str | None = None) -> set[str]:
    """Absolute paths of the installed SKILL.md files, from the image's `arm-skills.txt` (relative to HOME)."""
    root_home = (home if home is not None else attempt_home(attempt)).rstrip("/")
    out: set[str] = set()
    for log in attempt.rglob("arm-skills.txt"):
        for line in log.read_text(errors="replace").splitlines():
            rel = line.strip()
            if not rel:
                continue
            out.add(rel if rel.startswith("/") else f"{root_home}/{rel}")
    return out


def _expand(token: str, home: str = HOME) -> str:
    return re.sub(r"^~(?=/)|\$\{HOME\}|\$HOME", home, token)


def _resolve(token: str, cwd: str | None, via_command: bool, command: str, home: str = HOME) -> str | None:
    """Absolute normalised path of a SKILL.md token, or None when it cannot be resolved."""
    path = _expand(token, home)
    if path.startswith("/"):
        return os.path.normpath(path)
    base = cwd
    if via_command and re.search(r"\bcd\b|\bpushd\b", command):
        # Only a single leading `cd DIR &&` (or `;`) is understood; any other directory change is unresolved.
        lead = re.match(r"\s*cd\s+(\S+)\s*(?:&&|;)", command)
        target = _expand(lead.group(1).strip("'\""), home) if lead and len(re.findall(r"\bcd\b|\bpushd\b", command)) == 1 else None
        if target is None or not (target.startswith("/") or cwd):
            return None
        base = os.path.normpath(os.path.join(cwd or "/", target))
    if base is None:
        return None
    return os.path.normpath(os.path.join(base, path))


_READER_CMDS = frozenset({
    "cat", "head", "tail", "sed", "awk", "gawk", "mawk", "nl", "less", "more", "bat", "batcat",
    "grep", "egrep", "fgrep", "rg", "ag", "cut", "tr", "tac", "fold", "fmt", "pr", "view",
    "od", "xxd", "hexdump", "strings", "jq", "yq", "source", ".",
})
_NON_READER_CMDS = frozenset({
    "test", "[", "[[", "ls", "dir", "vdir", "stat", "echo", "printf", "realpath", "readlink",
    "dirname", "basename", "which", "whereis", "type", "rm", "rmdir", "mv", "cp", "touch",
    "chmod", "chown", "chgrp", "ln", "mkdir", "mktemp", "wc", "file", "fd", "tree",
    "du", "df", "true", "false", ":",
})
_SCRIPT_RUNTIMES = frozenset({"python", "python3", "node", "perl", "ruby"})
_SCRIPT_READ_CALL = re.compile(r"\b(?:open|read_text|read_bytes|readFile(?:Sync)?|createReadStream|read)\s*\(|\bFile\.read\b|\bIO\.read\b")
_GIT_VALUE_OPTS = frozenset({"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix"})
_GIT_READ_SUBCMDS = frozenset({"diff", "show", "grep", "cat-file"})
_GIT_NON_READ_SUBCMDS = frozenset({"status", "ls-files", "ls-tree", "check-ignore", "rev-parse", "add", "rm", "mv", "checkout", "restore", "reset", "clean"})
_ENV_ASSIGN = re.compile(r"[A-Za-z_][A-Za-z0-9_]*=.*")


def _shell_segments(command: str) -> list[str]:
    """Split a shell string on unquoted separators (`&&`, `||`, `;`, `|`, newlines)."""
    segments: list[str] = []
    start, quote, i, n = 0, "", 0, len(command)
    while i < n:
        ch = command[i]
        if quote:
            if ch == "\\" and quote == '"' and i + 1 < n:
                i += 2
                continue
            if ch == quote:
                quote = ""
            i += 1
            continue
        if ch == "\\" and i + 1 < n:
            i += 2
            continue
        if ch in ("'", '"'):
            quote = ch
            i += 1
            continue
        if command.startswith(("&&", "||"), i):
            segments.append(command[start:i])
            i += 2
            start = i
            continue
        if ch in (";", "|", "\n"):
            segments.append(command[start:i])
            i += 1
            start = i
            continue
        i += 1
    segments.append(command[start:])
    return [s for s in segments if s.strip()]


def _segment_reads_token(segment: str, token: str, in_audit: bool) -> bool:
    if re.search(rf"(?<![<])<(?!<)\s*['\"]?{re.escape(token)}", segment):
        return True
    try:
        words = shlex.split(segment, posix=True)
    except ValueError:
        words = segment.split()
    i, n = 0, len(words)
    while i < n:
        w = words[i]
        if w in ("(", "{", "if", "elif", "then", "else", "while", "until", "do", "!", "command", "nohup", "exec", "time"):
            i += 1
            while i < n and words[i].startswith("-") and words[i] not in ("-", "--"):
                i += 1
            continue
        if w == "env":
            i += 1
            while i < n:
                if words[i] in ("-u", "-C", "-S"):
                    i += 2
                elif words[i].startswith("-") or _ENV_ASSIGN.fullmatch(words[i]):
                    i += 1
                else:
                    break
            continue
        if w == "sudo":
            i += 1
            while i < n and words[i].startswith("-"):
                i += 2 if words[i] in ("-u", "-g", "-C", "-h", "-p") else 1
            continue
        if w == "nice":
            i += 1
            while i < n and words[i].startswith("-"):
                i += 2 if words[i] == "-n" else 1
            continue
        if w == "timeout":
            i += 1
            while i < n and words[i].startswith("-"):
                i += 2 if words[i] in ("-k", "-s", "--signal", "--kill-after") else 1
            if i < n:
                i += 1
            continue
        if _ENV_ASSIGN.fullmatch(w):
            i += 1
            continue
        break
    if i >= n:
        return in_audit
    cmd = os.path.basename(words[i])
    if cmd in ("sh", "bash", "zsh", "dash", "ksh"):
        j = i + 1
        while j < n:
            flag = words[j]
            if flag == "--":
                break
            if flag.startswith("-") and "c" in flag[1:]:
                for inner in words[j + 1:]:
                    if token in inner:
                        return _shell_reads_token(inner, token, in_audit)
                break
            j += 1
    if cmd in _SCRIPT_RUNTIMES:
        j = i + 1
        while j < n:
            flag = words[j]
            if flag in ("-c", "-e") and j + 1 < n:
                if _SCRIPT_READ_CALL.search(words[j + 1]):
                    return True
                j += 2
                continue
            if (flag.startswith(("-c", "-e")) and len(flag) > 2) and _SCRIPT_READ_CALL.search(flag[2:]):
                return True
            j += 1
        return in_audit
    if cmd == "find":
        j = i + 1
        while j < n:
            if words[j] in ("-exec", "-execdir"):
                end = j + 1
                while end < n and words[end] not in (";", "+"):
                    end += 1
                sub = words[j + 1 : end]
                if sub:
                    replaced = [token if w == "{}" else w.replace("{}", token) for w in sub]
                    if not any(token in w for w in replaced):
                        replaced.append(token)
                    if _segment_reads_token(shlex.join(replaced), token, in_audit):
                        return True
                j = end + 1
                continue
            j += 1
        return False
    if cmd == "git":
        j = i + 1
        while j < n and words[j].startswith("-"):
            opt = words[j]
            j += 2 if opt in _GIT_VALUE_OPTS and j + 1 < n else 1
        if j < n:
            subcmd = words[j]
            if subcmd in _GIT_READ_SUBCMDS:
                return True
            if subcmd in _GIT_NON_READ_SUBCMDS:
                return False
        return in_audit
    if cmd in _READER_CMDS:
        return True
    if cmd in _NON_READER_CMDS:
        return False
    return in_audit


def _shell_reads_token(command: str, token: str, in_audit: bool) -> bool:
    """True when a shell command reads `token` rather than merely stating/echoing/testing its path."""
    matching = [seg for seg in _shell_segments(command) if token in seg]
    return any(_segment_reads_token(seg, token, in_audit) for seg in (matching or [command]))


def record_loads(attempt: Path, host: str, audit_files: set[str] | None = None, home: str | None = None) -> dict:
    """Loads, workspace reads and failed lookups from the host's record.

    `audit_files` are the skills whose installed SKILL.md the audit saw opened after the scan; they settle a
    path that could not be resolved.
    """
    resolved_home = home if home is not None else attempt_home(attempt)
    installed = installed_files(attempt, resolved_home)
    names = {Path(p).parent.name for p in installed}
    audit_files = audit_files or set()
    cwd = session_cwd(attempt, host)
    loads: dict[str, str] = {}
    workspace: list[dict] = []
    failed: list[dict] = []
    first: dict | None = None  # the earliest load: when, and how many tool calls came before it
    first_loads: dict[str, dict] = {}  # the same for each skill's own first load

    def note_load(name: str, how: str, index: int, ts: float) -> None:
        nonlocal first
        if name not in loads:
            loads[name] = how
            first_loads[name] = {"ts": ts, "calls_before": index}
            if first is None:
                first = first_loads[name]

    for index, call in enumerate(tool_calls(attempt, host)):
        tool, params = call["tool"], call["params"]
        label = f"{call['via']}: {tool}" if call.get("via") else tool
        named = SKILL_TOOLS[host].get(tool)
        if named and params.get(named):
            name = str(params[named])
            if name in names:
                note_load(name, f"{label} tool call", index, call["ts"])
            else:
                failed.append({"tool": label, "name": name})
            continue
        how = f"{label.lower() if host == 'opencode' else label} of SKILL.md"
        param = READ_TOOLS[host].get(tool)
        command = params.get("command") if isinstance(params.get("command"), str) else ""
        tokens = [str(params[param])] if param and params.get(param) else SKILL_TOKEN.findall(command)
        call_cwd = params.get("workdir") or cwd
        for token in tokens:
            if not token.endswith("SKILL.md"):
                continue
            resolved = _resolve(token, call_cwd, not param, command, resolved_home)
            name = Path(resolved or _expand(token, resolved_home)).parent.name
            is_installed = resolved in installed or (resolved is None and name in audit_files)
            if not param and not _shell_reads_token(command, token, name in audit_files if is_installed else False):
                continue
            if is_installed:
                note_load(name, how, index, call["ts"])
            else:
                workspace.append({"tool": label, "path": resolved or token})
    return {"loads": loads, "workspace": workspace, "failed": failed, "first_load": first, "first_loads": first_loads}


def audit_events(attempt: Path) -> list[tuple[float, str, bool]]:
    """(epoch seconds, skill directory path, is a SKILL.md file open) for every open the watcher logged."""
    events = []
    for log in attempt.rglob("skill-opens.log"):
        for line in log.read_text(errors="replace").splitlines():
            parts = line.split(" ", 2)
            if len(parts) != 3 or parts[1] not in ("OPEN", "OPEN,ISDIR"):
                continue
            path = parts[2].rstrip("/")
            if parts[1] == "OPEN" and path.endswith("/SKILL.md"):
                events.append((float(parts[0]), path[: -len("/SKILL.md")], True))
            elif parts[1] == "OPEN,ISDIR":
                events.append((float(parts[0]), path, False))
    return sorted(events)


def audit_loads(attempt: Path, host: str, skills: set[str]) -> dict[str, str]:
    """Skills the file audit shows touched after the startup scan: a SKILL.md open, or (OpenCode's
    skill tool) an open of the skill's own directory."""
    end = startup_end(attempt, host)
    if end is None:
        return {}
    seen: dict[str, str] = {}
    for ts, directory, is_file in audit_events(attempt):
        name = Path(directory).name
        if ts >= end and name in skills:
            seen.setdefault(name, "SKILL.md open" if is_file else "directory open")
    return seen


# Whether the audit can see a skill-tool load. Droid's and Claude Code's skill tools open no file, so the audit is
# blind to them; OpenCode's lists the skill directory. A load that reads the file (`... of SKILL.md`) opens it, so
# the audit sees a SKILL.md open.
AUDIT_SEES = {("opencode", "skill tool call"): "directory open"}


def audit_sees(host: str, how: str) -> str | None:
    return "SKILL.md open" if how.endswith("of SKILL.md") else AUDIT_SEES.get((host, how))


def verdict(attempt: Path, host: str) -> dict:
    """The attempt's skill loads from the host record, the audit's view, and each disagreement with its cause."""
    home = attempt_home(attempt)
    skills = {Path(p).parent.name for p in installed_files(attempt, home)}
    audit = audit_loads(attempt, host, skills)
    record = record_loads(attempt, host, {n for n, how in audit.items() if how == "SKILL.md open"}, home)
    loads = record["loads"]
    disagreements = []
    for name, how in sorted(loads.items()):
        expected = audit_sees(host, how)
        if expected is None:
            disagreements.append({"skill": name, "cause": f"audit cannot see a load by {how}: the host opens no skill file for it"})
        elif name not in audit:
            disagreements.append({"skill": name, "cause": f"{how} recorded but no {expected} after the startup scan"})
    unmatched = [(name, how) for name, how in sorted(audit.items()) if name not in loads]
    if len(unmatched) > RESCAN_MIN:
        # Claude Code reopens every installed SKILL.md after its first read of a skill file; one entry says so.
        disagreements.append({"skill": "*", "cause": f"{len(unmatched)} SKILL.md files opened after the startup scan with no matching tool call: a catalogue rescan, not loads"})
    else:
        for name, how in unmatched:
            disagreements.append({"skill": name, "cause": f"{how} after the startup scan with no matching tool call in the host record"})
    return {
        "loaded": sorted(loads),
        "evidence": loads,
        "audit_loads": sorted(audit),
        "workspace_skill_reads": record["workspace"],
        "failed_lookups": record["failed"],
        "first_load": record["first_load"],
        "first_loads": record["first_loads"],
        "disagreements": disagreements,
        "scanned": len({d for _, d, is_file in audit_events(attempt) if is_file}),
    }
