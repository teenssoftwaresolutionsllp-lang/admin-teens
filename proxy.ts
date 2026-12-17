import { NextResponse, type NextRequest } from "next/server";
import { verifyCognitoAccessToken } from "@/lib/cognito-auth";
import { refreshCognitoSession } from "@/lib/cognito-client";
import { withCognitoTransaction } from "@/lib/cognito-identity";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;

  const isDashboardPath = path.startsWith("/dashboard");
  const isPortalPath = path.startsWith("/portal");
  const isWorkspacePath = path.startsWith("/workspace");
  const isLoginPath = path === "/login";
  const isChangePasswordPath = path === "/change-password";
  const isApiPath = path.startsWith("/api/");

  const isChangePasswordApi = path === "/api/auth/change-password";
  const isLoginApi = path === "/api/auth/login";
  const isLogoutApi = path === "/api/auth/logout";
  const isRefreshApi = path === "/api/auth/refresh";

  const isProtectedAppPath =
    isDashboardPath || isPortalPath || isWorkspacePath;

  const isProtectedRequest =
    isProtectedAppPath ||
    isChangePasswordPath ||
    (isApiPath &&
      !isChangePasswordApi &&
      !isLoginApi &&
      !isLogoutApi &&
      !isRefreshApi);

  let accessToken = request.cookies.get("hrms_access_token")?.value;
  let refreshedAccessToken: string | null = null;
  let refreshedAccessTokenMaxAge = 3600;
  let clearSessionCookies = false;
  let refreshUnavailable = false;

  let claims = accessToken
    ? await verifyCognitoAccessToken(accessToken)
    : null;

  // Do not refresh inside the refresh endpoint itself.
  if (!claims && !isRefreshApi) {
    const refreshToken = request.cookies.get("hrms_refresh_token")?.value;
    const username = request.cookies.get("hrms_cognito_username")?.value;

    if (refreshToken && username) {
      try {
        const result = await refreshCognitoSession(refreshToken, username);
        const newAccessToken = result.AuthenticationResult?.AccessToken;

        if (
          newAccessToken &&
          (await verifyCognitoAccessToken(newAccessToken))
        ) {
          accessToken = newAccessToken;
          refreshedAccessToken = newAccessToken;
          refreshedAccessTokenMaxAge =
            result.AuthenticationResult?.ExpiresIn ?? 3600;
          claims = await verifyCognitoAccessToken(newAccessToken);

          // Forward the renewed token to the route/page being processed.
          request.cookies.set("hrms_access_token", newAccessToken);
        } else {
          clearSessionCookies = true;
        }
      } catch (error) {
        const errorName = error instanceof Error ? error.name : "";

        if (
          errorName === "NotAuthorizedException" ||
          errorName === "RefreshTokenReuseException" ||
          errorName === "InvalidParameterException"
        ) {
          clearSessionCookies = true;
        } else {
          refreshUnavailable = true;
          console.error("COGNITO PROXY REFRESH ERROR:", errorName);
        }
      }
    } else if (accessToken || refreshToken || username) {
      clearSessionCookies = true;
    }
  }

  const applySessionCookies = (response: NextResponse) => {
    if (refreshedAccessToken) {
      response.cookies.set("hrms_access_token", refreshedAccessToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: refreshedAccessTokenMaxAge,
      });
    }

    if (clearSessionCookies) {
      response.cookies.set("hrms_access_token", "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      response.cookies.set("hrms_refresh_token", "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
      response.cookies.set("hrms_cognito_username", "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production" && process.env.HRMS_ALLOW_INSECURE_TEST_COOKIES !== "true",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  };

  if (refreshUnavailable && isProtectedRequest) {
    return applySessionCookies(
      NextResponse.json(
        {
          error:
            "Unable to verify your session right now. Please try again.",
        },
        { status: 503 },
      ),
    );
  }

  let profile: {
    id: string;
    role: string | null;
    must_change_password: boolean | null;
  } | null = null;

  if (claims && accessToken) {
    try {
      profile = await withCognitoTransaction(
        accessToken,
        async (client, actorId) => {
          const result = await client.query(
            `SELECT id, role, must_change_password
             FROM public.profiles
             WHERE id = $1
             LIMIT 1`,
            [actorId],
          );

          return result.rows[0] ?? null;
        },
      );
    } catch (error) {
      console.error("COGNITO PROXY AUTH ERROR:", {
        message:
          error instanceof Error ? error.message : "Unknown error",
        path,
      });

      if (isProtectedRequest) {
        return applySessionCookies(
          NextResponse.json(
            {
              error:
                "Unable to verify your account security status. Please try again.",
            },
            { status: 503 },
          ),
        );
      }
    }
  }

  const isAuthenticated = profile !== null;

  if (!isAuthenticated && (isProtectedAppPath || isChangePasswordPath)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    url.searchParams.set("next", path);
    return applySessionCookies(NextResponse.redirect(url));
  }

  if (isAuthenticated && profile) {
    // Authorization comes only from the RDS profile.
    const role = profile.role || "employee";

    const mustChangePassword =
      role === "employee" &&
      profile.must_change_password === true;

    if (mustChangePassword) {
      if (
        isApiPath &&
        !isChangePasswordApi &&
        !isLoginApi &&
        !isLogoutApi
      ) {
        return applySessionCookies(
          NextResponse.json(
            {
              error:
                "You must change your initial password before accessing HRMS.",
              mustChangePassword: true,
              redirectTo: "/change-password",
            },
            { status: 403 },
          ),
        );
      }

      if (!isApiPath && !isChangePasswordPath) {
        const url = request.nextUrl.clone();
        url.pathname = "/change-password";
        url.search = "";
        return applySessionCookies(NextResponse.redirect(url));
      }
    }

    if (isLoginPath) {
      const destination = mustChangePassword
        ? "/change-password"
        : role === "employee"
          ? "/portal/profile"
          : "/dashboard";

      const url = request.nextUrl.clone();
      url.pathname = destination;
      url.search = "";
      return applySessionCookies(NextResponse.redirect(url));
    }
  }

  return applySessionCookies(
    NextResponse.next({
      request: {
        headers: request.headers,
      },
    }),
  );
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/portal/:path*",
    "/workspace/:path*",
    "/change-password",
    "/login",
    "/api/:path*",
  ],
};
