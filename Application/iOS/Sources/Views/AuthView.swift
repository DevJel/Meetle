import SwiftUI

struct AuthView: View {
    @EnvironmentObject private var store: AppStore

    enum Mode: String { case signIn, otp, signUp, setup }

    @State private var mode: Mode = .signIn
    @State private var name = ""
    @State private var orgName = ""
    @State private var email = ""
    @State private var password = ""
    @State private var otpCode = ""
    @State private var challengeId: String?
    @State private var previewOtp: String?
    @State private var enableMfa = false
    @State private var busy = false
    @State private var errorText: String?

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                VStack(spacing: 10) {
                    MeetleLogoMark(size: 48)
                    Text("MEETLE")
                        .font(.title2.weight(.heavy))
                        .tracking(4)
                        .foregroundStyle(MeetleTheme.ink)
                    Text(headerSubtitle)
                        .font(.subheadline)
                        .foregroundStyle(MeetleTheme.muted)
                        .multilineTextAlignment(.center)
                }
                .padding(.top, 28)

                VStack(spacing: 14) {
                    if let errorText {
                        Text(errorText)
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(MeetleTheme.danger)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                            .background(MeetleTheme.danger.opacity(0.1), in: RoundedRectangle(cornerRadius: 10))
                    }

                    if mode == .signUp || mode == .setup {
                        labeledField("Full name", text: $name, prompt: "Jordan Lee")
                        labeledField("Workspace name", text: $orgName, prompt: "Acme Studio")
                    }

                    if challengeId == nil {
                        labeledField("Email", text: $email, prompt: "you@company.com", keyboard: .emailAddress)
                    }

                    if mode == .signIn || mode == .signUp || mode == .setup {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Password")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(MeetleTheme.muted)
                            SecureField("Enter password", text: $password)
                                .textFieldStyle(.plain)
                                .padding(12)
                                .background(MeetleTheme.background, in: RoundedRectangle(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(MeetleTheme.line))
                        }
                    }

                    if mode == .setup {
                        Toggle("Require Email OTP two-factor sign-in", isOn: $enableMfa)
                            .font(.footnote.weight(.medium))
                            .tint(MeetleTheme.accent)
                    }

                    if challengeId != nil {
                        VStack(alignment: .leading, spacing: 6) {
                            Text("6-digit verification code")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(MeetleTheme.muted)
                            TextField("000000", text: $otpCode)
                                .keyboardType(.numberPad)
                                .font(.title3.monospaced().weight(.bold))
                                .multilineTextAlignment(.center)
                                .padding(12)
                                .background(MeetleTheme.background, in: RoundedRectangle(cornerRadius: 10))
                                .overlay(RoundedRectangle(cornerRadius: 10).stroke(MeetleTheme.accent))
                            if let previewOtp {
                                Text("Preview code: \(previewOtp)")
                                    .font(.caption.monospaced())
                                    .foregroundStyle(MeetleTheme.accent)
                            }
                        }
                    }

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack {
                            if busy { ProgressView().tint(MeetleTheme.accentInk) }
                            Text(primaryButtonTitle)
                                .font(.subheadline.weight(.bold))
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 13)
                        .background(MeetleTheme.accent, in: RoundedRectangle(cornerRadius: 12))
                        .foregroundStyle(MeetleTheme.accentInk)
                    }
                    .disabled(busy)
                    .padding(.top, 4)

                    if challengeId == nil {
                        if mode == .signIn {
                            Button("Sign in with email code instead") {
                                mode = .otp
                                errorText = nil
                            }
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(MeetleTheme.accent)
                        } else if mode == .otp {
                            Button("Sign in with password") {
                                mode = .signIn
                                errorText = nil
                            }
                            .font(.footnote.weight(.semibold))
                            .foregroundStyle(MeetleTheme.accent)
                        }
                    } else {
                        Button("Start over") {
                            challengeId = nil
                            otpCode = ""
                            previewOtp = nil
                        }
                        .font(.footnote.weight(.semibold))
                        .foregroundStyle(MeetleTheme.muted)
                    }
                }
                .meetleCard(padding: 20)

                if challengeId == nil {
                    HStack(spacing: 4) {
                        if mode == .signUp || mode == .setup {
                            Text("Already have an account?")
                                .foregroundStyle(MeetleTheme.muted)
                            Button("Sign in") {
                                mode = .signIn
                                errorText = nil
                            }
                            .fontWeight(.semibold)
                            .foregroundStyle(MeetleTheme.accent)
                        } else {
                            Text("New to MEETLE?")
                                .foregroundStyle(MeetleTheme.muted)
                            Button("Sign up") {
                                mode = store.setupRequired ? .setup : .signUp
                                errorText = nil
                            }
                            .fontWeight(.semibold)
                            .foregroundStyle(MeetleTheme.accent)
                        }
                    }
                    .font(.footnote)
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, 32)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
        }
        .background(MeetleTheme.background.ignoresSafeArea())
        .onAppear {
            if store.setupRequired {
                mode = .setup
            }
        }
    }

    private var headerSubtitle: String {
        switch mode {
        case .signIn: "Sign in to manage your schedule and meetings."
        case .otp: "We'll email you a one-time 6-digit verification code."
        case .signUp: "Create your account and start scheduling."
        case .setup: "Create your workspace owner account."
        }
    }

    private var primaryButtonTitle: String {
        if challengeId != nil { return "Verify code" }
        switch mode {
        case .signIn: return "Sign in"
        case .otp: return "Send verification code"
        case .signUp: return "Create account"
        case .setup: return "Create workspace"
        }
    }

    private func labeledField(
        _ title: String,
        text: Binding<String>,
        prompt: String,
        keyboard: UIKeyboardType = .default
    ) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.caption.weight(.semibold))
                .foregroundStyle(MeetleTheme.muted)
            TextField(prompt, text: text)
                .keyboardType(keyboard)
                .textInputAutocapitalization(keyboard == .emailAddress ? .never : .words)
                .autocorrectionDisabled(keyboard == .emailAddress)
                .padding(12)
                .background(MeetleTheme.background, in: RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(MeetleTheme.line))
        }
    }

    private func submit() async {
        errorText = nil
        busy = true
        defer { busy = false }

        do {
            if let activeChallenge = challengeId {
                let session = try await store.api.verifyOtp(challengeId: activeChallenge, code: otpCode.trimmingCharacters(in: .whitespaces))
                await store.applySession(session)
                return
            }

            switch mode {
            case .signIn:
                let res = try await store.api.login(email: email.trimmingCharacters(in: .whitespaces), password: password)
                if res.otpRequired == true, let id = res.challengeId {
                    challengeId = id
                    previewOtp = res.previewOtp
                } else if let session = res.asSession {
                    await store.applySession(session)
                }
            case .otp:
                let res = try await store.api.requestOtp(email: email.trimmingCharacters(in: .whitespaces))
                challengeId = res.challengeId
                previewOtp = res.previewOtp
            case .signUp:
                let session = try await store.api.register(
                    name: name.trimmingCharacters(in: .whitespaces),
                    email: email.trimmingCharacters(in: .whitespaces),
                    password: password,
                    orgName: orgName.trimmingCharacters(in: .whitespaces).isEmpty ? nil : orgName
                )
                await store.applySession(session)
            case .setup:
                let session = try await store.api.setupAdmin(
                    name: name.trimmingCharacters(in: .whitespaces),
                    email: email.trimmingCharacters(in: .whitespaces),
                    password: password,
                    orgName: orgName.trimmingCharacters(in: .whitespaces),
                    mfaEnabled: enableMfa
                )
                await store.applySession(session)
            }
        } catch {
            errorText = error.localizedDescription
        }
    }
}
