import { createBrowserRouter } from "react-router-dom";
import { AppShell } from "@/components/layout/AppShell";
import { UploadPage } from "@/features/upload/UploadPage";
import { ReconstructionPage } from "@/features/reconstruction/ReconstructionPage";
import { ComparePage } from "@/features/compare/ComparePage";

export const router = createBrowserRouter([
  { element: <AppShell />, children: [
    { path: "/", element: <UploadPage /> },
    { path: "/reconstruction", element: <ReconstructionPage /> },
    { path: "/compare", element: <ComparePage /> },
  ]},
]);
