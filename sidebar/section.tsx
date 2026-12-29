import { Heading } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import styles from "./sidebar.module.css";

/** A group of rows under its label. */
export function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
	return (
		<section aria-label={title} className={styles.section}>
			<Heading className={styles.title} level={3} size={6}>
				{title}
			</Heading>
			{children}
		</section>
	);
}
