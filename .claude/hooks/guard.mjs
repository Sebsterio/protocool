#!/usr/bin/env node
// The project's one PreToolUse hook (Bash, PowerShell, Edit, Write, MultiEdit, NotebookEdit). It catches accidents; it
// is not enforcement: the `main` ruleset and the user's review are (ADR 0011). Exit 2 blocks the call and shows stderr
// to Claude. Shell commands nested in another shell (bash -c, cmd /c, Start-Process) or in $(…) are checked too.
//
// - git push: blocks pushes to main or master (also a bare push while on one), --mirror, --all and force pushes.
// - gh pr merge is allowed only when all of these hold (anything else is the user's merge):
//   - it is the whole command (nothing chained before or after it);
//   - squash, with --match-head-commit <sha> equal to the PR's head, and no --admin or --auto;
//   - the PR goes into main (or master), is open and not a draft, and its `ci-pass` check succeeded;
//   - no changed file is one the user merges (userMerges: .claude/**, .github/**, .codex/**, .agents/**, any CLAUDE.md
//     or AGENTS.md, docs/spec/**, docs/decisions/**, scripts/setup-gcp.sh, scripts/restore-test.sh, and the agent and
//     secret-scan config).
//   When the PR can't be read, the merge is blocked.
// - Releases to production are the user's to start and approve (ADR 0010): `gh workflow run` works for preview.yml only,
//   and `gh run rerun` not for a run of the Release workflow, or one that can't be looked up. An approval is a gh api
//   write, so it is blocked too.
// - Also blocked: gh api writes (except creating or editing a milestone) and GraphQL mutations, retargeting a PR to
//   main, gh aliases and extensions, repo/secret/variable/auth/ruleset/workflow admin, printing the token, git
//   credential, and calling api.github.com with curl or Invoke-RestMethod.
// - .env files hold secrets: blocks commands that read, print or change one (cat, Get-Content, grep KEY .env, gh -F,
//   a redirect). A command that only names one is allowed: a search pattern (`grep -rn "\.env" server`), a commit
//   message or PR text, ls, Test-Path, git status. Edit, Write, MultiEdit and NotebookEdit on a .env file are blocked;
//   the Read tool is covered by the deny rules in settings.json.
// - codex: a direct call is blocked, apart from --version, --help, `features list` and `login status`. Delegation goes
//   through .claude/skills/codex/run.mjs, which sets the sandbox and keeps the user's Codex config out.
// If the hook itself fails, the call is blocked (fail closed).
//
// Tests set GUARD_MERGE_FIXTURE to a JSON file with { pr, files }, and GUARD_RUN_FIXTURE to one with { workflowName },
// instead of calling gh.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TAIL = "Don't retry in another form; if it's needed, ask the user.";
const RETRY = "Retrying like that is fine";
const SECRETS = ".env files hold secrets and stay unread and unchanged; refer to variables by name";

// ---- Parsing shell commands ----

// Programs that run their argument as a command line: their arguments are checked as commands too.
const SHELLS = new Set([
	"bash",
	"sh",
	"zsh",
	"cmd",
	"powershell",
	"pwsh",
	"start-process",
	"invoke-expression",
	"iex",
	"wsl",
	"env",
	"xargs",
	"npx",
	"npm-exec",
]);
const SHELL_FLAGS = new Set([
	"-c",
	"/c",
	"/k",
	"/s",
	"-command",
	"-argumentlist",
	"-noprofile",
	"-noninteractive",
	"-filepath",
	"-wait",
	"-nonewwindow",
	"-lc",
	"--",
]);

function tokenize(s) {
	const out = [];
	const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
	let m;
	while ((m = re.exec(s))) out.push(m[1] ?? m[2] ?? m[3]);
	return out;
}

// `C:\x\gh.exe` → `gh`; `Start-Process` → `start-process`.
const exeName = (t) =>
	String(t)
		.replace(/^.*[\\/]/, "")
		.replace(/\.(exe|cmd|bat)$/i, "")
		.toLowerCase();

// A heredoc's body is data (a PR body, a file's text), not commands: replace it with a placeholder, keeping the rest of
// the tag's line (`cat <<'EOF' > .env` still redirects; `cat <<'EOF'; git push …` still pushes). Unless it feeds a shell
// (`bash <<EOF`), where the body is commands and stays.
function withoutHeredocs(command) {
	return command.replace(
		/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g,
		(match, _q, _tag, rest, offset) => {
			const line = command.slice(command.lastIndexOf("\n", offset) + 1, offset);
			const feedsShell = (line + rest)
				.split(/[|;&]/)
				.some((part) => SHELLS.has(exeName(tokenize(part)[0] || "")));
			return feedsShell ? match : `<<heredoc${rest}`;
		}
	);
}

// Split on separators and tokenize each part. A part that runs another shell (`bash -c '…'`, `cmd /c "…"`,
// `Start-Process gh -ArgumentList '…'`) also yields the inner command's parts. The plain split errs towards checking
// more, which suits the push and merge checks. A lone `&` (a background job) separates too, but not in `2>&1` or `&>`.
// The commands inside `$(…)` and backticks are parts of their own, so a merge with a substitution is never "alone".
function segments(command, depth = 0) {
	const out = [];
	const plain = withoutHeredocs(command);
	for (const part of plain.split(/&&|\|\||[;|\n]|(?<![<>&])&(?![>&])/)) {
		const tokens = tokenize(part);
		if (!tokens.length) continue;
		out.push(tokens);
		const shellAt = tokens.findIndex((t) => SHELLS.has(exeName(t)));
		if (shellAt >= 0 && depth < 3) {
			const inner = tokens
				.slice(shellAt + 1)
				.filter((t) => !SHELL_FLAGS.has(t.toLowerCase()))
				.join(" ");
			out.push(...segments(inner, depth + 1));
		}
	}
	if (depth < 3) for (const inner of substitutions(plain)) out.push(...segments(inner, depth + 1));
	return out;
}

// Split on `;`, `|`, `||`, `&&` and newlines, but not inside quotes: `grep -E "a|b" f` is one command. Outside quotes,
// `\` (bash) and a backtick before a quote (PowerShell) escape the next character. A lone `&` separates too (not in
// `2>&1` or `&>`). The insides of `$(…)` and backticks
// (outside single quotes) are returned as extra parts. Each part is { text, piped }, where piped means a single `|`
// follows it. Used by the .env check, where a false split would block a harmless command.
function splitOutsideQuotes(s, depth = 0) {
	const out = [];
	let cur = "";
	let quote = "";
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (quote) {
			cur += c;
			if (quote === '"' && c === "\\" && i + 1 < s.length) cur += s[++i];
			else if (c === quote) quote = "";
		} else if ((c === "\\" || (c === "`" && /["']/.test(s[i + 1] || ""))) && i + 1 < s.length) {
			cur += c + s[++i];
		} else if (c === '"' || c === "'") {
			quote = c;
			cur += c;
		} else if (
			c === ";" ||
			c === "\n" ||
			c === "|" ||
			(c === "&" && !/[<>]/.test(s[i - 1] || "") && s[i + 1] !== ">")
		) {
			const double = (c === "|" || c === "&") && s[i + 1] === c;
			out.push({ text: cur, piped: c === "|" && !double });
			cur = "";
			if (double) i++;
		} else cur += c;
	}
	out.push({ text: cur, piped: false });
	const parts = out.filter((part) => part.text.trim());
	if (depth < 3)
		for (const inner of substitutions(s)) parts.push(...splitOutsideQuotes(inner, depth + 1));
	return parts;
}

// The commands inside `$(…)` and backticks, outside single quotes. Quotes as in bash.
function substitutions(s) {
	const found = [];
	let quote = "";
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		if (quote === "'") {
			if (c === "'") quote = "";
			continue;
		}
		if (c === "\\") {
			i++;
			continue;
		}
		if (c === '"') quote = quote ? "" : '"';
		else if (c === "'" && !quote) quote = "'";
		else if (c === "$" && s[i + 1] === "(") {
			let level = 0;
			let j = i + 1;
			for (; j < s.length; j++) {
				if (s[j] === "(") level++;
				else if (s[j] === ")" && --level === 0) break;
			}
			found.push(s.slice(i + 2, j));
			i = j;
		} else if (c === "`" && !/["']/.test(s[i + 1] || "")) {
			const j = s.indexOf("`", i + 1);
			found.push(s.slice(i + 1, j < 0 ? s.length : j));
			i = j < 0 ? s.length : j;
		}
	}
	return found;
}

// ---- Paths ----

// The name Windows opens for a path segment: without an alternate data stream (`.env::$DATA`, `.env:x`) and without
// trailing dots and spaces (`.env.` is `.env`). A drive (`C:`) is left alone.
const windowsName = (segment) =>
	/^[a-z]:$/i.test(segment)
		? segment
		: segment.replace(/:.*$/, "").replace(/[. ]+$/, "") || segment;

// `.env`, `.env.local` and the like, but not `.env.example`.
function isEnvFile(p) {
	const base = windowsName(String(p).replace(/\\/g, "/").split("/").pop());
	return /^\.env(\..+)?$/i.test(base) && !/^\.env\.example$/i.test(base);
}

// Files whose PRs the user merges (ADR 0011): the agent's config, CI, instructions, the spec and the ADRs, plus the
// secret-scan config and .env files. A predicate on a repo-relative path.
const USER_FILES = new Set([
	"claude.md",
	"agents.md",
	"agents.override.md",
	".mcp.json",
	".gitleaksignore",
	".gitleaks.toml",
]);
// The user runs these with full rights on Google Cloud
const USER_SCRIPTS = new Set(["scripts/setup-gcp.sh", "scripts/restore-test.sh"]);
function userMerges(p) {
	const parts = String(p)
		.replace(/\\/g, "/")
		.toLowerCase()
		.split("/")
		.map(windowsName)
		.filter((s) => s && s !== ".");
	const path = parts.join("/");
	return (
		parts.includes(".claude") ||
		parts.includes(".github") ||
		parts.includes(".codex") ||
		parts.includes(".agents") ||
		USER_FILES.has(parts.at(-1)) ||
		USER_SCRIPTS.has(path) ||
		path.startsWith("docs/spec/") ||
		path.startsWith("docs/decisions/") ||
		isEnvFile(p)
	);
}

// ---- git push ----

const PROTECTED = new Set(["main", "master"]);
const PUSH_VALUE_FLAGS = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);

function currentBranch(cwd) {
	try {
		return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
			cwd,
			encoding: "utf8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {
		return "";
	}
}

const isProtected = (ref) => PROTECTED.has(ref.replace(/^\+/, "").replace(/^refs\/heads\//, ""));

function checkPush(tokens, branch) {
	const gitIdx = tokens.findIndex((t) => exeName(t) === "git");
	if (gitIdx < 0) return "";
	const pushIdx = tokens.indexOf("push", gitIdx + 1);
	if (pushIdx < 0) return "";
	const positional = [];
	for (let i = pushIdx + 1; i < tokens.length; i++) {
		// A quote left over from a split inside quotes (`"+feat&x:main"`) doesn't hide the ref.
		const t = tokens[i].replace(/^["']+|["']+$/g, "");
		if (PUSH_VALUE_FLAGS.has(t)) {
			i++;
			continue;
		}
		if (/^--force/.test(t)) return `force-push (${t}) is not allowed`;
		if (t === "--mirror" || t === "--all") return `${t} would push protected branches`;
		if (/^-[a-zA-Z]+$/.test(t) && t.includes("f")) return `force-push (${t}) is not allowed`;
		if (t.startsWith("-")) continue;
		positional.push(t);
	}
	const refspecs = positional.slice(1); // the first positional is the remote
	if (refspecs.length === 0) return isProtected(branch) ? `bare push while on ${branch}` : "";
	for (const spec of refspecs) {
		if (spec.startsWith("+")) return `force refspec (${spec}) is not allowed`;
		// "src:dst" pushes src to dst; ":dst" deletes dst; a bare ref pushes to the same name.
		let dst = spec.includes(":") ? spec.slice(spec.indexOf(":") + 1) : spec;
		// A substitution such as `$(git branch --show-current)` is taken to be the current branch.
		if (dst === "HEAD" || /\$\(|`/.test(dst)) dst = branch;
		if (isProtected(dst)) return `push to ${dst} is not allowed; open a PR instead`;
	}
	return "";
}

// ---- gh ----

const MERGE_VALUE_FLAGS = new Set([
	"-t",
	"--subject",
	"-b",
	"--body",
	"-F",
	"--body-file",
	"-R",
	"--repo",
	"-A",
	"--author-email",
	"--match-head-commit",
]);

function gh(args, cwd) {
	return execFileSync("gh", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function loadPr(selector, repo, cwd) {
	if (process.env.GUARD_MERGE_FIXTURE)
		return JSON.parse(readFileSync(process.env.GUARD_MERGE_FIXTURE, "utf8"));
	const repoArgs = repo ? ["-R", repo] : [];
	const pr = JSON.parse(
		gh(
			[
				"pr",
				"view",
				...(selector ? [selector] : []),
				...repoArgs,
				"--json",
				"number,state,isDraft,baseRefName,headRefOid,statusCheckRollup",
			],
			cwd
		)
	);
	const endpoint = `repos/${repo || "{owner}/{repo}"}/pulls/${pr.number}/files`;
	const files = gh(
		["api", endpoint, "--paginate", "--jq", ".[] | .filename, (.previous_filename // empty)"],
		cwd
	)
		.split("\n")
		.map((s) => s.trim())
		.filter(Boolean);
	return { pr, files };
}

function ciPassed(rollup) {
	const runs = (rollup || []).filter((c) => (c.name || c.context) === "ci-pass");
	return runs.length > 0 && runs.every((c) => (c.conclusion || c.state) === "SUCCESS");
}

// Splits `--flag=value` and glued short flags such as `-Rowner/repo` into [flag, value].
function splitFlag(t) {
	if (t.startsWith("--") && t.includes("="))
		return [t.slice(0, t.indexOf("=")), t.slice(t.indexOf("=") + 1)];
	if (/^-[A-Za-z].+/.test(t) && MERGE_VALUE_FLAGS.has(t.slice(0, 2)))
		return [t.slice(0, 2), t.slice(2)];
	return [t, undefined];
}

function checkMerge(args, cwd) {
	let selector = "";
	let repo = "";
	let sha = "";
	let squash = false;
	let disableAuto = false;
	for (let i = 0; i < args.length; i++) {
		const t = args[i];
		const [flag, inline] = splitFlag(t);
		if (flag === "--admin") return "--admin bypasses the rules; the user merges this PR";
		if (flag === "--auto")
			return "--auto merges later without these checks; merge when ci-pass is green instead";
		if (flag === "--disable-auto") disableAuto = true;
		if (flag === "-m" || flag === "--merge" || flag === "-r" || flag === "--rebase")
			return "only squash merges are allowed (--squash)";
		if (/^-[a-zA-Z]{2,}$/.test(t)) return `write short flags separately (${t})`;
		if (flag === "-s" || flag === "--squash") squash = true;
		if (MERGE_VALUE_FLAGS.has(flag)) {
			const v = inline ?? args[++i] ?? "";
			if (flag === "-R" || flag === "--repo") repo = v;
			if (flag === "--match-head-commit") sha = v;
			continue;
		}
		if (!t.startsWith("-") && !selector) selector = t;
	}
	if (disableAuto) return "";
	if (!squash) return "merge with --squash";
	if (!sha) return "pass --match-head-commit <head sha> so the merge is of the commit CI checked";

	let data;
	try {
		data = loadPr(selector, repo, cwd);
	} catch (e) {
		return `couldn't read the PR to check the merge rule (${String(e.message || e).split("\n")[0]})`;
	}
	const { pr, files } = data;
	if (pr.state !== "OPEN") return `PR #${pr.number} is ${pr.state}`;
	if (pr.isDraft) return `PR #${pr.number} is a draft`;
	if (!pr.headRefOid || sha.length < 7 || !pr.headRefOid.startsWith(sha)) {
		return `--match-head-commit ${sha} isn't the head of PR #${pr.number} (${pr.headRefOid})`;
	}
	if (!ciPassed(pr.statusCheckRollup)) return `ci-pass hasn't succeeded on PR #${pr.number}`;
	if (!files.length) return `PR #${pr.number} lists no changed files`;
	if (!PROTECTED.has(pr.baseRefName))
		return `PR #${pr.number} goes into ${pr.baseRefName}, not main; the user merges it`;
	const theirs = files.filter(userMerges);
	if (theirs.length) {
		const list = theirs.slice(0, 5).join(", ") + (theirs.length > 5 ? ", …" : "");
		return `PR #${pr.number} changes files the user merges (${list}); ADR 0011`;
	}
	return "";
}

function checkApi(args) {
	let method = "";
	let hasFields = false;
	let fromFile = false;
	let mutation = false;
	let endpoint = "";
	const field = (v = "") => {
		hasFields = true;
		if (/mutation/i.test(v)) mutation = true;
		if (/=@|^@|\$/.test(v)) fromFile = true;
	};
	for (let i = 0; i < args.length; i++) {
		const t = args[i];
		if (t === "-X" || t === "--method") method = (args[++i] || "").toUpperCase();
		else if (t.startsWith("--method=")) method = t.slice(9).toUpperCase();
		else if (/^-[A-Za-z]*X[A-Za-z]+$/.test(t)) method = t.slice(t.indexOf("X") + 1).toUpperCase();
		else if (t === "--input" || t.startsWith("--input=")) {
			hasFields = true;
			fromFile = true;
			if (t === "--input") i++;
		} else if (["-f", "-F", "--field", "--raw-field"].includes(t)) field(args[++i]);
		else if (/^(-f|-F)./.test(t) || /^--(field|raw-field)=/.test(t)) field(t);
		else if (!t.startsWith("-") && !endpoint) endpoint = t;
	}
	if (endpoint === "graphql") {
		if (fromFile)
			return "gh api graphql with a query from a file, stdin or a variable can't be checked; write the query inline";
		return mutation ? "GraphQL mutations through gh api are not allowed" : "";
	}
	const effective = method || (hasFields ? "POST" : "GET");
	// Milestones are routine and gh has no subcommand for them: allow creating and editing one, with the body inline.
	if (!fromFile && effective === "POST" && /^\/?repos\/[^/]+\/[^/]+\/milestones$/.test(endpoint))
		return "";
	if (
		!fromFile &&
		effective === "PATCH" &&
		/^\/?repos\/[^/]+\/[^/]+\/milestones\/\d+$/.test(endpoint)
	)
		return "";
	return effective === "GET"
		? ""
		: `gh api ${effective} calls are not allowed; use a gh subcommand (pr, issue, label, run)`;
}

// `gh run rerun [<run>] [--job <job>] [--failed] [--debug]`. The run's workflow decides.
function checkRerun(words, cwd) {
	const RELEASE = "a release to production is the user's to start (ADR 0010)";
	const target = [];
	// A redirect isn't an argument: `2>&1`, `2>$null`, or `2> out`, whose target is a word of its own
	const args = words.filter(
		(w, i) => !/^(\d*|&)[<>]/.test(w) && !/^(\d*|&)[<>]+$/.test(words[i - 1] ?? "")
	);
	if (args.some((a) => /[$`]/.test(a)))
		return `write the run's number itself, not a variable or $(…), so that the guard can look it up. ${RETRY}`;
	for (let i = 0; i < args.length; i++) {
		const [flag, inline] = /^-[Rj]./.test(args[i])
			? [args[i].slice(0, 2), args[i].slice(2)]
			: splitFlag(args[i]);
		if (["-R", "--repo", "-j", "--job"].includes(flag))
			target.push(flag, inline ?? args[++i] ?? "");
		else if (!flag.startsWith("-")) target.push(flag);
		else if (!["--failed", "--debug", "-d"].includes(flag))
			return `can't tell which run ${flag} means; ${RELEASE}`;
	}
	let workflow;
	try {
		workflow = JSON.parse(
			process.env.GUARD_RUN_FIXTURE
				? readFileSync(process.env.GUARD_RUN_FIXTURE, "utf8")
				: gh(["run", "view", ...target, "--json", "workflowName"], cwd)
		).workflowName;
	} catch (e) {
		return `couldn't look up the run (${String(e.message || e).split("\n")[0]}); ${RELEASE}`;
	}
	return !workflow || /release/i.test(workflow) ? RELEASE : "";
}

const BLOCKED_SUBCOMMANDS = {
	repo: ["edit", "delete", "rename", "archive", "unarchive"],
	secret: ["set", "delete", "remove"],
	variable: ["set", "delete", "remove"],
	auth: ["token", "login", "logout", "refresh", "switch", "setup-git"],
	workflow: ["enable", "disable"],
	ruleset: ["create", "edit", "delete"],
	alias: ["set", "import"],
	extension: ["install", "upgrade", "exec"],
	ext: ["install", "upgrade", "exec"],
};

function checkGh(tokens, cwd, alone) {
	const g = tokens.findIndex((t) => exeName(t) === "gh");
	if (g < 0) return "";
	// Skip the flags before the command and before its subcommand, such as `-R owner/repo` (`gh -R o/r pr -R o/r merge`).
	let rest = tokens.slice(g + 1);
	const lead = [];
	const skipFlags = () => {
		while (rest[0]?.startsWith("-"))
			lead.push(...rest.splice(0, /^(-R|--repo)$/.test(rest[0]) ? 2 : 1));
	};
	skipFlags();
	const cmd = rest.shift();
	if (cmd !== "api") skipFlags(); // it has no subcommand, and checkApi reads its flags
	const [sub, ...args] = rest;
	if (cmd === "pr" && sub === "merge") {
		if (!alone) return "run gh pr merge on its own, with nothing chained before or after it";
		return checkMerge(lead.concat(args), cwd);
	}
	if (cmd === "pr" && sub === "edit") {
		for (let i = 0; i < args.length; i++) {
			const [flag, inline] = args[i].startsWith("--base=")
				? ["--base", args[i].slice(7)]
				: /^-B./.test(args[i])
					? ["-B", args[i].slice(2)]
					: [args[i]];
			if (
				(flag === "--base" || flag === "-B") &&
				/^(main|master)$/.test(inline ?? args[i + 1] ?? "")
			) {
				return "retargeting a PR to main is the user's call";
			}
		}
	}
	if (cmd === "auth" && sub === "status" && args.some((a) => a === "--show-token" || a === "-t"))
		return "printing the GitHub token is not allowed";
	if (cmd === "workflow" && sub === "run" && args[0] !== "preview.yml")
		return "gh workflow run works for preview.yml only (name it first): a release to production is the user's to start (ADR 0010)";
	if (cmd === "run" && sub === "rerun") return checkRerun(lead.concat(args), cwd);
	if (cmd === "api") return checkApi([sub, ...args].filter((x) => x !== undefined));
	if (BLOCKED_SUBCOMMANDS[cmd]?.includes(sub))
		return `gh ${cmd} ${sub} changes repo, account or gh settings; the user does that`;
	return "";
}

function checkOther(tokens) {
	const exe = exeName(tokens[0] || "");
	if (exe === "git" && tokens.slice(1).find((t) => !t.startsWith("-")) === "credential")
		return "git credential reads or changes stored credentials";
	if (
		["curl", "wget", "invoke-restmethod", "invoke-webrequest", "iwr", "irm"].includes(exe) &&
		tokens.some((t) => /api\.github\.com/i.test(t))
	) {
		return "call the GitHub API through gh, not curl or Invoke-RestMethod";
	}
	return "";
}

// ---- codex ----

// Programs that run the command named after their own flags, with the flags of theirs that take a value.
const RUNNERS = new Map([
	["npx", ["-p", "--package"]],
	["bunx", []],
	["npm-exec", ["-p", "--package"]],
	["env", ["-u", "--unset", "-C", "--chdir"]],
	["nohup", []],
	["timeout", ["-s", "--signal", "-k", "--kill-after"]],
	["xargs", ["-n", "-I", "-P", "-L", "-a", "-d", "-s", "-E"]],
]);
// Shell words that can stand before a command.
const PREFIXES = new Set(
	"if then do else elif while until time exec command builtin ! start".split(" ")
);

// The command's words without what only launches it: `X=1 timeout 60 npx -y @openai/codex@1` → `@openai/codex@1`.
function launched(tokens) {
	const words = tokens.map((t) => t.replace(/^[({]+|[)}]+$/g, "")).filter(Boolean);
	for (;;) {
		while (words.length && (/^[A-Za-z_]\w*=/.test(words[0]) || PREFIXES.has(words[0])))
			words.shift();
		const exe = exeName(words[0] || "");
		const viaPackageManager =
			["npm", "pnpm", "yarn"].includes(exe) && ["exec", "x", "dlx"].includes(words[1]);
		if (!viaPackageManager && !RUNNERS.has(exe)) return words;
		words.splice(0, viaPackageManager ? 2 : 1);
		const valued = RUNNERS.get(exe) || ["-p", "--package"];
		while (words[0]?.startsWith("-") || (exe === "timeout" && /^\d/.test(words[0] || "")))
			words.splice(0, valued.includes(words[0]) ? 2 : 1);
	}
}

// Only the command position counts, so a branch or folder named codex is fine. Quoted text is data, unless it is
// handed to another shell. Message text is dropped first.
function checkCodex(command, depth = 0) {
	const reason = "call Codex through .claude/skills/codex/run.mjs (the codex skill)";
	for (const part of splitOutsideQuotes(withoutHeredocs(command))) {
		const words = launched(tokenize(withoutMessages(part.text).trim()));
		const exe = exeName(words[0] || "")
			.replace(/\.ps1$/, "")
			.replace(/(?<=.)@.*$/, "");
		const args = words.slice(1).filter((a) => !/^\d*[<>]/.test(a));
		if (exe === "node") {
			const runsCodex = (a) => /@openai\/codex\/bin\/codex\.js$/i.test(a.replace(/\\/g, "/"));
			if (args.some(runsCodex)) return reason;
		}
		if (SHELLS.has(exe) && depth < 3) {
			const inner = args.filter((t) => !SHELL_FLAGS.has(t.toLowerCase())).join(" ");
			const found = checkCodex(inner, depth + 1);
			if (found) return found;
		}
		if (exe !== "codex") continue;
		// After `--`, `--help` is the prompt.
		const flags = args.includes("--") ? args.slice(0, args.indexOf("--")) : args;
		const harmless =
			flags.some((a) => a === "--help" || a === "-h") ||
			["--version", "-V", "features list", "login status"].includes(args.join(" "));
		if (!harmless) return reason;
	}
	return "";
}

// ---- .env files ----

const ENV_RE = /(?<![\w$.])\.env(?:\.[\w.-]+)?(?![\w-])/gi;
const namesEnv = (text) =>
	[...text.matchAll(ENV_RE)].find((m) => m[0].toLowerCase() !== ".env.example")?.[0];

// Commands that only look at a file's name or metadata, never its contents. Naming a .env file in one is fine; any
// other command that names one is taken to read, print or change it.
const NAMES_ONLY = new Set(["ls", "dir", "gci", "get-childitem", "test-path", "get-item", "stat"]);
const GIT_NAMES_ONLY = new Set(["status", "check-ignore", "check-attr", "ls-files", "log"]);

// Searches whose first positional argument (or -e/--regexp/-Pattern value) is a pattern, not a file name. The pattern
// is dropped only when the whole command is understood: every flag in it is on these lists. Anything else (an unknown
// or abbreviated flag, -f, a cluster such as -ie, a second -e) leaves the command whole, so a .env in it blocks.
const SEARCHES = new Set(["grep", "egrep", "fgrep", "rg", "select-string", "sls"]);
const GREP_SHORT = /^-[rRnilLcvwxEFPosqHhIazSuN]+$/;
const GREP_LONG = new Set(
	"--recursive --line-number --ignore-case --files-with-matches --files-without-match --count --invert-match --word-regexp --line-regexp --extended-regexp --fixed-strings --perl-regexp --only-matching --no-messages --quiet --with-filename --no-filename --text --null --hidden --no-ignore --smart-case --case-sensitive --no-line-number --color --colour --heading --no-heading --column --vimgrep --multiline".split(
		" "
	)
);
const NUM_FLAGS = new Set([
	"-A",
	"-B",
	"-C",
	"-m",
	"--max-count",
	"--context",
	"--after-context",
	"--before-context",
	"--max-depth",
]);
// Flags whose value is a glob or a file type: the value stays in the checked text (`-g '.env*'` still blocks).
const VALUE_FLAGS = new Set([
	"--include",
	"--exclude",
	"--exclude-dir",
	"-g",
	"--glob",
	"--iglob",
	"-t",
	"--type",
	"-T",
	"--type-not",
]);
const PS_SWITCHES = new Set([
	"-simplematch",
	"-casesensitive",
	"-allmatches",
	"-notmatch",
	"-quiet",
	"-list",
	"-raw",
]);
const PS_PATHS = new Set(["-path", "-literalpath"]);
// Substitutions in a pattern are checked as commands of their own (splitOutsideQuotes); braces may expand to a file.
const safePattern = (t) => t !== undefined && !/[{}]/.test(t);

// How many tokens the known flag at rest[i] takes (1 or 2), or 0 for a flag this hook doesn't know.
function knownFlag(rest, i, ps) {
	const t = rest[i];
	const key = t.split("=")[0];
	const lower = key.toLowerCase();
	if (ps) return PS_SWITCHES.has(lower) ? 1 : PS_PATHS.has(lower) && t === key ? 2 : 0;
	if (t === "--" || GREP_SHORT.test(t) || GREP_LONG.has(lower) || /^-[ABCm]\d+$/.test(t)) return 1;
	if (NUM_FLAGS.has(key))
		return t !== key
			? /^\d+$/.test(t.slice(key.length + 1))
				? 1
				: 0
			: /^\d+$/.test(rest[i + 1] || "")
				? 2
				: 0;
	if (VALUE_FLAGS.has(key)) return t !== key ? 1 : 2;
	return 0;
}

// A command's tokens without a search's pattern: `grep -rn "\.env" src` → `grep -rn src`. Other commands unchanged.
function withoutSearchPattern(tokens) {
	const exe = exeName(tokens[0] || "");
	let at = SEARCHES.has(exe) ? 1 : -1;
	if (exe === "git") {
		const sub = tokens.findIndex((t, k) => k > 0 && !t.startsWith("-"));
		if (tokens[sub] === "grep") at = sub + 1;
	}
	if (at < 0) return tokens;
	const ps = exe === "select-string" || exe === "sls";
	const rest = tokens.slice(at);
	const isPatternFlag = (t) =>
		ps
			? t.toLowerCase() === "-pattern"
			: t === "-e" || t === "--regexp" || t.startsWith("--regexp=");
	// With a pattern flag anywhere, every positional argument is a file: `grep .env -e KEY` reads .env.
	const explicit = rest.some(isPatternFlag);
	let pattern = -1;
	let width = 0;
	for (let i = 0; i < rest.length;) {
		const t = rest[i];
		if (pattern < 0 && isPatternFlag(t)) {
			[pattern, width] = [i, t.includes("=") ? 1 : 2];
			i += width;
		} else if (t.startsWith("-") && t !== "-") {
			const n = knownFlag(rest, i, ps);
			if (!n) return tokens;
			i += n;
		} else {
			if (pattern < 0 && !explicit) [pattern, width] = [i, 1];
			i++;
		}
	}
	if (pattern < 0) return tokens;
	const value = width === 2 ? rest[pattern + 1] : rest[pattern].replace(/^--regexp=/, "");
	if (!safePattern(value)) return tokens;
	return [...tokens.slice(0, at), ...rest.slice(0, pattern), ...rest.slice(pattern + width)];
}

// Message text is not a file operation: drop the message values of git commit/tag/notes/merge/stash (-m) and of gh
// (-t, -b, --subject), so a commit message or issue comment that mentions `.env` doesn't block. Other flags stay
// (`cat -b .env`, `git commit -t .env`, `gh issue comment -F .env`).
const GIT_MESSAGE = /(^|\s)(-[a-zA-Z]*m|--message)(=|\s+)("(?:[^"\\]|\\.)*"|'[^']*'|\S+)/g;
const GH_MESSAGE = /(^|\s)(-t|--title|-b|--body|--subject)(=|\s+)("(?:[^"\\]|\\.)*"|'[^']*'|\S+)/g;
const gitSub = (tokens) => {
	let i = 1;
	while (i < tokens.length && tokens[i].startsWith("-"))
		i += tokens[i] === "-C" || tokens[i] === "-c" ? 2 : 1;
	return tokens[i];
};
function withoutMessages(part) {
	const tokens = tokenize(part.trim());
	const exe = exeName(tokens[0] || "");
	if (exe === "gh") return part.replace(GH_MESSAGE, "$1$2$3text");
	if (exe !== "git") return part;
	return ["commit", "tag", "notes", "merge", "stash"].includes(gitSub(tokens))
		? part.replace(GIT_MESSAGE, "$1$2$3text")
		: part;
}

function checkEnv(full) {
	for (const part of splitOutsideQuotes(withoutHeredocs(full))) {
		const raw = withoutMessages(part.text);
		// A redirect from or into a .env file reads or writes it, whatever the command.
		for (const r of raw.matchAll(/[<>]\s*["']?([^\s"'<>|;&()]+)/g)) {
			if (namesEnv(r[1])) return `the command redirects ${r[1]}; ${SECRETS}`;
		}
		const tokens = tokenize(raw.trim());
		const exe = exeName(tokens[0] || "");
		// Names-only, unless piped into the next command: `gci .env | sls KEY` reads it.
		const namesOnly = NAMES_ONLY.has(exe) || (exe === "git" && GIT_NAMES_ONLY.has(gitSub(tokens)));
		if (namesOnly && !part.piped) continue;
		// A value glued to a short flag is still a file name: `-F.env` → `-F .env`.
		const text = withoutSearchPattern(tokens)
			.map((t) => t.replace(/^(-[A-Za-z])(?=\.)/, "$1 "))
			.join(" ");
		const name = namesEnv(text);
		if (name) return `the command reads, prints or changes ${name}; ${SECRETS}`;
	}
	return "";
}

// ---- Main ----

function block(reason) {
	process.stderr.write(`Blocked by .claude/hooks/guard.mjs: ${reason}\n`);
	process.exit(2);
}

function readStdin() {
	return new Promise((resolve) => {
		let data = "";
		process.stdin.setEncoding("utf8");
		process.stdin.on("data", (c) => (data += c));
		process.stdin.on("end", () => resolve(data));
	});
}

async function main() {
	let input;
	try {
		input = JSON.parse(await readStdin());
	} catch {
		process.exit(0);
	}
	try {
		const ti = input?.tool_input || {};
		const cwd = input.cwd || process.cwd();
		if (typeof ti.command === "string") {
			const command = ti.command;
			const segs = segments(command);
			if (/\bpush\b/.test(command)) {
				const branch = currentBranch(cwd);
				for (const tokens of segs) {
					const reason = checkPush(tokens, branch);
					if (reason) block(`${reason}. All work goes through PRs (AGENTS.md).`);
				}
			}
			for (const tokens of segs) {
				const reason = checkGh(tokens, cwd, segs.length === 1) || checkOther(tokens);
				if (reason) block(reason.endsWith(RETRY) ? `${reason}.` : `${reason}. ${TAIL}`);
			}
			const codex = checkCodex(command);
			if (codex) block(`${codex}.`);
			const env = checkEnv(command);
			if (env) block(`${env}.`);
			process.exit(0);
		}
		const path = ti.file_path || ti.notebook_path;
		if (typeof path === "string" && isEnvFile(path)) block(`${path}: ${SECRETS}.`);
	} catch (e) {
		block(
			`the hook failed (${String(e?.message || e).split("\n")[0]}), so the call is blocked. ${TAIL}`
		);
	}
	process.exit(0);
}

main();
