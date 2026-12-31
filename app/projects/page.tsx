import { Metadata } from "next";
import ProjectsList from "@/components/ProjectsList";

const TITLE = "Projects – Eric Li";
const DESCRIPTION = "Products, apps and games by Eric Li.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: "https://www.ericli.io/projects",
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://www.ericli.io/projects",
    siteName: "Eric Li",
    type: "website",
  },
};

export default function ProjectsPage() {
  return <ProjectsList />;
}
