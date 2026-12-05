import { USE_MOCK } from "./api";
import * as real from "./realReconstructionApi";
import * as mock from "./mockReconstructionApi";

const impl = USE_MOCK ? mock : real;
export const submitReconstruction = impl.submitReconstruction;
export const getJob = impl.getJob;
