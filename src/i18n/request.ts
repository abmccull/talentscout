import { getRequestConfig } from "next-intl/server";
import { englishMessages } from "./messages";

export default getRequestConfig(async () => englishMessages);
