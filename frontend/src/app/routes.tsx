import { createBrowserRouter } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { UploadPage } from "@/features/upload/UploadPage";
import { ReconstructionPage } from "@/features/reconstruction/ReconstructionPage";
import { ComparePage } from "@/features/compare/ComparePage";
import { JobRoute } from "@/features/reconstruction/JobRoute";

export const router = createBrowserRouter([
  { element: <AppShell />, children: [
    { path: "/", element: <UploadPage /> },
    { path: "/reconstruction", element: <ReconstructionPage /> },
    { path: "/jobs/:jobId", element: <JobRoute /> },
    { path: "/compare", element: <ComparePage /> },
  ]},
]);
