import PhotosUI
import SwiftUI

struct ProfileSettingsView: View {
    @EnvironmentObject private var store: AppStore

    @State private var name = ""
    @State private var title = ""
    @State private var handle = ""
    @State private var tagline = ""
    @State private var bio = ""
    @State private var avatarUrl = ""
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var saving = false
    @State private var showAdmin = false

    var body: some View {
        Form {
            Section("Account") {
                HStack(spacing: 14) {
                    AvatarView(
                        urlString: avatarUrl.isEmpty ? store.authUser?.avatarUrl : avatarUrl,
                        name: store.authUser?.name ?? "Host",
                        initials: store.authUser?.initials ?? "ME",
                        size: 56
                    )
                    VStack(alignment: .leading, spacing: 4) {
                        Text(store.authUser?.name ?? "")
                            .font(.headline.weight(.bold))
                        Text("\(store.authUser?.email ?? "") · \(store.activeRole?.label ?? "")")
                            .font(.caption)
                            .foregroundStyle(MeetleTheme.muted)
                        PhotosPicker(selection: $selectedPhoto, matching: .images) {
                            Text("Upload photo")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(MeetleTheme.accent)
                        }
                    }
                }
                TextField("Full name", text: $name)
                TextField("Job title", text: $title)
                TextField("Public handle", text: $handle)
                    .textInputAutocapitalization(.never)
                TextField("Tagline", text: $tagline)
                TextField("Short bio", text: $bio, axis: .vertical).lineLimit(2...4)

                Button(saving ? "Saving…" : "Save profile") {
                    Task { await saveProfile() }
                }
                .fontWeight(.bold)
                .foregroundStyle(MeetleTheme.accent)
                .disabled(saving)
            }

            if store.memberships.count > 1 {
                Section("Workspaces") {
                    ForEach(store.memberships) { m in
                        Button {
                            Task { await store.switchTenant(m.tenant.id) }
                        } label: {
                            HStack {
                                Text(m.tenant.name).foregroundStyle(MeetleTheme.ink)
                                Spacer()
                                if m.tenant.id == store.activeTenant?.id {
                                    Image(systemName: "checkmark").foregroundStyle(MeetleTheme.accent)
                                }
                            }
                        }
                    }
                }
            }

            Section("Preferences") {
                Toggle("Dark appearance", isOn: $store.darkMode)
                    .tint(MeetleTheme.accent)
                if let user = store.authUser {
                    Toggle("Email OTP two-factor auth", isOn: Binding(
                        get: { user.mfaEnabled },
                        set: { enabled in Task { await store.toggleMfa(enabled) } }
                    ))
                    .tint(MeetleTheme.accent)
                }
                if store.settings != nil {
                    Picker("Default platform", selection: Binding(
                        get: { store.settings?.defaultProvider ?? .msTeams },
                        set: { val in store.settings?.defaultProvider = val }
                    )) {
                        ForEach(PlatformId.allCases) { p in
                            Text(p.label).tag(p)
                        }
                    }
                    Button("Save workspace preferences") {
                        Task { await store.saveSettings() }
                    }
                    .foregroundStyle(MeetleTheme.accent)
                }
            }

            Section("Administration") {
                Button("Open Admin Console") {
                    showAdmin = true
                }
            }

            Section {
                Button("Sign out", role: .destructive) {
                    Task { await store.signOut() }
                }
            }
        }
        .navigationTitle("Profile")
        .onAppear(perform: syncFromStore)
        .onChange(of: selectedPhoto) { _, newItem in
            guard let newItem else { return }
            Task {
                #if canImport(UIKit)
                if let data = try? await newItem.loadTransferable(type: Data.self),
                   let dataURI = AvatarImageCompressor.compressToDataURI(data) {
                    avatarUrl = dataURI
                    store.showToast("Photo ready — tap Save profile")
                }
                #endif
            }
        }
        .sheet(isPresented: $showAdmin) {
            NavigationStack {
                AdminView()
            }
        }
    }

    private func syncFromStore() {
        name = store.authUser?.name ?? ""
        title = store.authUser?.title ?? store.settings?.profile.title ?? ""
        avatarUrl = store.authUser?.avatarUrl ?? store.settings?.profile.avatarUrl ?? ""
        handle = store.settings?.profile.handle ?? ""
        tagline = store.settings?.profile.tagline ?? ""
        bio = store.settings?.profile.bio ?? ""
    }

    private func saveProfile() async {
        saving = true
        defer { saving = false }
        do {
            let res = try await store.api.updateProfile(
                name: name.trimmingCharacters(in: .whitespaces),
                title: title.trimmingCharacters(in: .whitespaces),
                avatarUrl: avatarUrl,
                handle: handle.lowercased(),
                tagline: tagline,
                bio: bio
            )
            store.authUser = res.user
            if let sp = res.settingsPayload {
                store.settings = sp.settings
            }
            store.showToast("Profile saved")
        } catch {
            store.showToast(error.localizedDescription)
        }
    }
}
