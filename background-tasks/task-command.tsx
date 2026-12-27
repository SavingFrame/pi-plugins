// A task's command as a shell shows it: after its prompt, colored and wrapped. A long one is cut to its first lines
// until it is opened.
import { Button, CopyButton } from "@earendil-works/elanor-react";
import { CodeText, ExpandLessIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./tasks.module.css";

export function TaskCommand({ command }: { readonly command: string }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const [long, setLong] = useState(false);
	const code = useRef<HTMLElement>(null);
	// Whether it is cut depends on the pane's width, so it is measured. An opened one keeps its toggle.
	useLayoutEffect(() => {
		const element = code.current;
		if (element === null || open) return;
		const measure = () => setLong(element.scrollHeight > element.clientHeight + 1);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [open]);
	return (
		<div className={styles.command} data-task-command="">
			<span aria-hidden="true" className={styles.sign}>
				$
			</span>
			<code className={styles.commandText} data-open={open ? "" : undefined} ref={code}>
				<CodeText code={command} language="bash" />
			</code>
			<CopyButton aria-label={t("copyCommand")} density="compact" value={command} />
			{(long || open) && (
				<Button
					aria-expanded={open}
					className={styles.more}
					density="compact"
					hierarchy="tertiary"
					iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					onClick={() => setOpen(!open)}
				>
					{open ? t("showLess") : t("showMore")}
				</Button>
			)}
		</div>
	);
}
