import Link from "next/link";
import { GAMES, linkTo, PROJECTS, type Project } from "@/lib/projects";
import { BORDER, FOCUS_NAME, MUTED, TEXT } from "@/lib/theme-classes";

const ROW = "flex items-center gap-4";

/** Two indexes like the one for writing, with a small picture of each thing. */
export default function ProjectsList() {
  return (
    <main
      className={`min-h-screen w-full font-sans text-sm leading-[1.5] font-normal ${TEXT}`}
    >
      <div className="mx-auto flex max-w-160 flex-col gap-12 p-6 pt-20 pb-32">
        <section className="flex flex-col gap-4">
          <h1 className={MUTED}>Projects</h1>
          <List projects={PROJECTS} />
        </section>
        <section className="flex flex-col gap-4">
          <h2 className={MUTED}>Games</h2>
          <List projects={GAMES} />
        </section>
      </div>
    </main>
  );
}

function List({ projects }: { projects: Project[] }) {
  return (
    <ul className="flex flex-col gap-3">
      {projects.map((project) => (
        <li key={project.label}>
          {project.href ? (
            <Link
              {...linkTo(project.href)}
              className={`group outline-hidden transition-opacity hover:opacity-60 ${ROW}`}
            >
              <Row project={project} />
            </Link>
          ) : (
            <div className={ROW}>
              <Row project={project} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function Row({ project }: { project: Project }) {
  return (
    <>
      <Picture name={project.image} />
      <span className={FOCUS_NAME}>
        {project.label}
        <span className="sr-only">: {project.detail}</span>
      </span>
      <span className={`ml-auto shrink-0 tabular-nums ${MUTED}`}>
        {project.date}
      </span>
    </>
  );
}

/** Black and white, and light or dark along with the page. */
function Picture({ name }: { name: string }) {
  return (
    <picture className="shrink-0">
      <source
        media="(prefers-color-scheme: dark)"
        srcSet={`/projects/${name}-dark.jpg`}
      />
      {/* Already small, and next/image can't swap it by color scheme. */}
      <img
        src={`/projects/${name}-light.jpg`}
        alt=""
        width={640}
        height={360}
        className={`aspect-video h-auto w-24 border md:w-32 ${BORDER}`}
      />
    </picture>
  );
}
