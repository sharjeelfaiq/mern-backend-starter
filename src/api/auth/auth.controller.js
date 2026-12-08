import { env } from "#config/env.config.js";
import { authService } from "./auth.service.js";
import { handlePromise } from "#lib/promise.lib.js";
import { getCookieOptions, getRefreshCookieOptions } from "#lib/cookie.lib.js";

const { COOKIE_NAME, REFRESH_COOKIE_NAME } = env;

const clearOptions = (options) => ({ ...options, maxAge: undefined });

export const authController = {
  signup: handlePromise(async (req, res) => {
    const requestBody = req.body;
    const responseBody = await authService.signup(requestBody);
    res.status(201).json(responseBody);
  }),

  signin: handlePromise(async (req, res) => {
    const { token, refresh, ...responseBody } = await authService.signin(
      req.body,
    );

    res
      .status(200)
      .cookie(COOKIE_NAME, token, getCookieOptions())
      .cookie(
        REFRESH_COOKIE_NAME,
        refresh.token,
        getRefreshCookieOptions(refresh),
      )
      .json(responseBody);
  }),

  refresh: handlePromise(async (req, res) => {
    const { token, refresh, ...responseBody } = await authService.refresh(
      req.cookies[REFRESH_COOKIE_NAME],
    );

    res.cookie(COOKIE_NAME, token, getCookieOptions());
    // Absent when another request already rotated this token moments ago;
    // the browser keeps the newer refresh cookie that request set.
    if (refresh)
      res.cookie(
        REFRESH_COOKIE_NAME,
        refresh.token,
        getRefreshCookieOptions(refresh),
      );

    res.status(200).json(responseBody);
  }),

  signOut: handlePromise(async (req, res) => {
    const responseBody = await authService.signOut(
      req.cookies[COOKIE_NAME],
      req.cookies[REFRESH_COOKIE_NAME],
    );

    res.clearCookie(COOKIE_NAME, clearOptions(getCookieOptions()));
    res.clearCookie(
      REFRESH_COOKIE_NAME,
      clearOptions(getRefreshCookieOptions()),
    );

    res.status(200).json(responseBody);
  }),

  forgotPassword: handlePromise(async (req, res) => {
    const responseBody = await authService.forgotPassword(req.body);
    res.status(200).json(responseBody);
  }),

  resetPassword: handlePromise(async (req, res) => {
    const requestBody = req.body;
    const responseBody = await authService.resetPassword(requestBody);
    res.status(200).json(responseBody);
  }),
};
