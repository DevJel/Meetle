package app.meetle.mobile.data

import app.meetle.mobile.BuildConfig
import com.jakewharton.retrofit2.converter.kotlinx.serialization.asConverterFactory
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import retrofit2.HttpException
import retrofit2.Retrofit
import java.io.IOException
import java.net.SocketTimeoutException
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

interface MeetleApiService {
    @GET("/api/bootstrap")
    suspend fun bootstrap(@Query("host") hostSlug: String? = null): BootstrapResponse

    @POST("/api/auth/setup")
    suspend fun setupAdmin(@Body body: SetupRequest): AuthSessionResponse

    @POST("/api/auth/login")
    suspend fun login(@Body body: LoginRequest): LoginResponse

    @POST("/api/auth/otp/request")
    suspend fun requestOtp(@Body body: OtpRequest): OtpRequestResponse

    @POST("/api/auth/otp/verify")
    suspend fun verifyOtp(@Body body: OtpVerifyRequest): AuthSessionResponse

    @POST("/api/auth/register")
    suspend fun register(@Body body: RegisterRequest): AuthSessionResponse

    @POST("/api/auth/switch-tenant")
    suspend fun switchTenant(@Body body: SwitchTenantRequest): AuthSessionResponse

    @PATCH("/api/auth/mfa")
    suspend fun setMfa(@Body body: MfaRequest): UserEnvelope

    @PATCH("/api/auth/profile")
    suspend fun updateProfile(@Body body: ProfileUpdateRequest): ProfileEnvelope

    @POST("/api/auth/logout")
    suspend fun logout(): GenericOk

    @POST("/api/event-types")
    suspend fun createEventType(@Body body: EventType): EventEnvelope

    @PUT("/api/event-types/{id}")
    suspend fun updateEventType(@Path("id") id: String, @Body body: EventType): EventEnvelope

    @DELETE("/api/event-types/{id}")
    suspend fun deleteEventType(@Path("id") id: String): GenericOk

    @POST("/api/bookings")
    suspend fun createBooking(@Body body: CreateBookingRequest): BookingEnvelope

    @PATCH("/api/bookings/{id}")
    suspend fun updateBooking(@Path("id") id: String, @Body body: UpdateBookingRequest): BookingEnvelope

    @DELETE("/api/bookings/{id}")
    suspend fun deleteBooking(@Path("id") id: String): GenericOk

    @POST("/api/invites/schedule")
    suspend fun sendScheduleInvite(@Body body: ScheduleInviteRequest): ShareEnvelope

    @POST("/api/bookings/{id}/share")
    suspend fun shareBooking(@Path("id") id: String, @Body body: ShareBookingRequest): ShareEnvelope

    @PUT("/api/settings")
    suspend fun saveSettings(@Body body: StoredSettingsPayload): SettingsEnvelope

    @GET("/api/admin/notifications")
    suspend fun fetchNotifications(): NotificationsEnvelope

    @PATCH("/api/admin/notifications/{id}/read")
    suspend fun markNotificationRead(@Path("id") id: String): UnreadEnvelope

    @POST("/api/admin/notifications/read-all")
    suspend fun markAllNotificationsRead(): UnreadEnvelope

    @GET("/api/admin/team")
    suspend fun fetchTeam(): TeamEnvelope

    @POST("/api/admin/invites")
    suspend fun inviteMember(@Body body: InviteMemberRequest): InviteEnvelope

    @DELETE("/api/admin/invites/{id}")
    suspend fun deleteInvite(@Path("id") id: String): GenericOk

    @PATCH("/api/admin/members/{membershipId}")
    suspend fun updateMemberRole(@Path("membershipId") membershipId: String, @Body body: UpdateMemberRoleRequest): GenericOk

    @DELETE("/api/admin/members/{membershipId}")
    suspend fun removeMember(@Path("membershipId") membershipId: String): GenericOk

    @GET("/api/admin/tenants")
    suspend fun fetchTenants(): TenantsEnvelope

    @POST("/api/admin/tenants")
    suspend fun createTenant(@Body body: CreateTenantRequest): TenantEnvelope

    @PATCH("/api/admin/tenants/current")
    suspend fun updateCurrentTenant(@Body body: UpdateTenantRequest): TenantEnvelope

    @GET("/api/admin/audit-logs")
    suspend fun fetchAuditLogs(): AuditEnvelope
}

object MeetleNetwork {
    // Session Bearer token kept strictly in memory (never written to unencrypted preferences).
    @Volatile
    var bearerToken: String? = null

    @Volatile
    var onUnauthorized: (() -> Unit)? = null

    val baseUrl: String = BuildConfig.MEETLE_API_BASE_URL.trimEnd('/')

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val okHttp = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val orig = chain.request()
            val reqBuilder = orig.newBuilder()
                .header("Content-Type", "application/json")
            val hadToken = bearerToken != null
            bearerToken?.let { token ->
                reqBuilder.header("Authorization", "Bearer $token")
            }
            val response = chain.proceed(reqBuilder.build())
            val path = orig.url.encodedPath
            if (response.code == 401 && hadToken && !path.contains("/api/auth/login") && !path.contains("/api/auth/otp")) {
                onUnauthorized?.invoke()
            }
            response
        }
        .build()

    val api: MeetleApiService by lazy {
        Retrofit.Builder()
            .baseUrl("$baseUrl/")
            .client(okHttp)
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(MeetleApiService::class.java)
    }

    fun extractErrorMessage(err: Throwable, fallback: String = "Something went wrong. Please try again."): String {
        return when (err) {
            is SocketTimeoutException -> "Request timed out. Please try again."
            is IOException -> "You appear to be offline. Check your connection and retry."
            is HttpException -> {
                val raw = runCatching { err.response()?.errorBody()?.string() }.getOrNull()
                val parsed = raw?.let {
                    runCatching { json.parseToJsonElement(it).jsonObject["error"]?.jsonPrimitive?.content }.getOrNull()
                }
                parsed?.takeIf { it.isNotBlank() } ?: "Request failed (${err.code()})"
            }
            else -> err.message?.takeIf { it.isNotBlank() } ?: fallback
        }
    }
}
