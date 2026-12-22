
/* =========================================
   VAULTIX - AWS CONFIGURATION
========================================= */

const AWS_REGION = "ap-southeast-2";

const USER_POOL_ID = "ap-southeast-2_LJAIYsWCP";

const CLIENT_ID = "1qeja5gcl8hidhce6u2mgghfk";

const API_URL =
    "https://i7abydb7cc.execute-api.ap-southeast-2.amazonaws.com/dev";


/* =========================================
   USER DISPLAY DETAILS
   Used only for displaying names in frontend.
========================================= */

const USER_DETAILS = {
    "193e14c8-9021-708d-dda3-8ac2139a8794": {
        userName: "Rahul Sharma",
        email: "rahul.admin@example.com",
        role: "Admin"
    },

    "59ce9428-2051-702e-7b68-fb693a7f05f4": {
        userName: "Riya Reddy",
        email: "riya.editor@example.com",
        role: "Editor"
    },

    "b9def468-1041-7098-3cfd-4b3471973597": {
        userName: "Arjun Kumar",
        email: "arjun.viewer@example.com",
        role: "Viewer"
    }
};


/* =========================================
   COGNITO INITIALIZATION
========================================= */

const poolData = {
    UserPoolId: USER_POOL_ID,
    ClientId: CLIENT_ID
};

const userPool =
    new AmazonCognitoIdentity.CognitoUserPool(poolData);

let currentUser = null;
let accessToken = null;
let currentRole = null;
let currentRecords = [];
let currentUserDetails = null;


/* =========================================
   ELEMENTS
========================================= */

const loginPage = document.getElementById("loginPage");
const dashboardPage = document.getElementById("dashboardPage");

const loginForm = document.getElementById("loginForm");
const loginButton = document.getElementById("loginButton");
const loginButtonText = document.getElementById("loginButtonText");
const loginError = document.getElementById("loginError");

const recordModal = document.getElementById("recordModal");
const viewModal = document.getElementById("viewModal");
const recordForm = document.getElementById("recordForm");

const recordsTableBody =
    document.getElementById("recordsTableBody");


/* =========================================
   HELPER FUNCTIONS
========================================= */

function showLoginError(message) {
    loginError.textContent = message;
}

function setLoginLoading(loading) {
    loginButton.disabled = loading;
    loginButtonText.textContent =
        loading ? "Signing in..." : "Sign in";
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function decodeJwt(token) {
    try {
        const payload = token.split(".")[1];
        const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");

        return JSON.parse(
            decodeURIComponent(
                atob(base64).split("").map(character =>
                    "%" + character.charCodeAt(0)
                        .toString(16).padStart(2, "0")
                ).join("")
            )
        );
    } catch (error) {
        throw new Error("Unable to read authentication token.");
    }
}

function getGroups(claims) {
    const value = claims["cognito:groups"];

    if (Array.isArray(value)) {
        return value;
    }

    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            if (Array.isArray(parsed)) return parsed;
        } catch (error) {
            // Continue with comma-separated parsing.
        }

        return value.split(",")
            .map(item => item.trim())
            .filter(Boolean);
    }

    return [];
}

function getDisplayDetails(claims) {
    const sub = claims.sub;

    const savedDetails = USER_DETAILS[sub];

    if (savedDetails) {
        return savedDetails;
    }

    return {
        userName: claims.name ||
            claims.email ||
            claims.username ||
            "Vaultix User",

        email: claims.email || "",

        role: currentRole
    };
}

function getErrorMessage(data, fallback) {
    if (typeof data === "string") return data;

    return data?.message ||
        data?.error ||
        data?.body?.message ||
        fallback;
}


/* =========================================
   LOGIN WITH AMAZON COGNITO
========================================= */

loginForm.addEventListener("submit", function (event) {
    event.preventDefault();

    showLoginError("");

    if (!window.AmazonCognitoIdentity) {
        showLoginError(
            "Cognito library could not load. Check your internet connection."
        );
        return;
    }

    const selectedRole =
        document.getElementById("role").value;

    const email =
        document.getElementById("email").value.trim();

    const password =
        document.getElementById("password").value;

    if (!selectedRole || !email || !password) {
        showLoginError("Please complete all fields.");
        return;
    }

    setLoginLoading(true);

    const authenticationDetails =
        new AmazonCognitoIdentity.AuthenticationDetails({
            Username: email,
            Password: password
        });

    const cognitoUser =
        new AmazonCognitoIdentity.CognitoUser({
            Username: email,
            Pool: userPool
        });

    cognitoUser.authenticateUser(authenticationDetails, {

        onSuccess: function (session) {
            try {
                const token =
                    session.getAccessToken().getJwtToken();

                const claims = decodeJwt(token);

                const groups = getGroups(claims);

                if (!groups.includes(selectedRole)) {
                    setLoginLoading(false);

                    showLoginError(
                        "Your account does not belong to the selected role. Please select your correct role."
                    );

                    cognitoUser.signOut();
                    return;
                }

                accessToken = token;
                currentUser = cognitoUser;
                currentRole = selectedRole;

                currentUserDetails =
                    getDisplayDetails(claims);

                sessionStorage.setItem(
                    "vaultixAccessToken",
                    token
                );

                sessionStorage.setItem(
                    "vaultixRole",
                    selectedRole
                );

                openDashboard(claims);

            } catch (error) {
                setLoginLoading(false);
                showLoginError(error.message);
            }
        },

        onFailure: function (error) {
            setLoginLoading(false);

            showLoginError(
                error.message ||
                "Login failed. Please check your credentials."
            );
        },

        newPasswordRequired: function () {
            setLoginLoading(false);

            showLoginError(
                "Your account requires a password change. Complete the Cognito password setup first."
            );
        },

        mfaRequired: function () {
            setLoginLoading(false);

            showLoginError(
                "Multi-factor authentication is required."
            );
        },

        totpRequired: function () {
            setLoginLoading(false);

            showLoginError(
                "Complete your authenticator verification."
            );
        }
    });
});


/* =========================================
   RESTORE EXISTING SESSION
========================================= */

function restoreSession() {
    const token =
        sessionStorage.getItem("vaultixAccessToken");

    const role =
        sessionStorage.getItem("vaultixRole");

    if (!token || !role) return;

    try {
        const claims = decodeJwt(token);

        if (claims.exp * 1000 <= Date.now()) {
            clearSession();
            return;
        }

        const groups = getGroups(claims);

        if (!groups.includes(role)) {
            clearSession();
            return;
        }

        accessToken = token;
        currentRole = role;

        currentUserDetails =
            getDisplayDetails(claims);

        const cognitoUser = userPool.getCurrentUser();

        if (!cognitoUser) {
            clearSession();
            return;
        }

        cognitoUser.getSession(function (error, session) {
            if (error || !session || !session.isValid()) {
                clearSession();
                return;
            }

            currentUser = cognitoUser;
            openDashboard(claims);
        });

    } catch (error) {
        clearSession();
    }
}

function clearSession() {
    sessionStorage.removeItem("vaultixAccessToken");
    sessionStorage.removeItem("vaultixRole");

    accessToken = null;
    currentRole = null;
    currentUser = null;
    currentUserDetails = null;

    loginPage.classList.remove("hidden");
    dashboardPage.classList.add("hidden");
}


/* =========================================
   OPEN DASHBOARD
========================================= */

function openDashboard(claims) {
    loginPage.classList.add("hidden");
    dashboardPage.classList.remove("hidden");

    const displayName =
        currentUserDetails?.userName || "Vaultix User";

    document.getElementById("profileName").textContent =
        displayName;

    document.getElementById("profileRole").textContent =
        currentRole;

    document.getElementById("profileAvatar").textContent =
        displayName.charAt(0).toUpperCase();

    document.getElementById("welcomeTitle").textContent =
        "Welcome back, " + displayName;

    document.getElementById("currentDate").textContent =
        new Date().toLocaleDateString("en-IN", {
            day: "numeric",
            month: "long",
            year: "numeric"
        });

    const canWrite =
        currentRole === "Admin" ||
        currentRole === "Editor";

    document.getElementById("addRecordButton")
        .classList.toggle("hidden", !canWrite);

    loadRecords();
}


/* =========================================
   API REQUEST FUNCTION
========================================= */

async function apiRequest(path, method = "GET", body = null) {
    if (!accessToken) {
        throw new Error(
            "Your session has expired. Please sign in again."
        );
    }

    const headers = {
        "Authorization": "Bearer " + accessToken,
        "Content-Type": "application/json"
    };

    const options = {
        method: method,
        headers: headers
    };

    if (body !== null) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(API_URL + path, options);

    const responseText = await response.text();

    let result = {};

    try {
        result = responseText ? JSON.parse(responseText) : {};
    } catch (error) {
        result = { message: responseText };
    }

    if (response.status === 401) {
        logout();

        throw new Error(
            "Your session expired. Please sign in again."
        );
    }

    if (!response.ok) {
        throw new Error(
            getErrorMessage(
                result,
                "Request failed: " + response.status
            )
        );
    }

    if (result.statusCode && result.statusCode >= 400) {
        throw new Error(
            getErrorMessage(
                result,
                "Request failed: " + result.statusCode
            )
        );
    }

    return result;
}


/* =========================================
   LOAD BUSINESS RECORDS
========================================= */

async function loadRecords() {
    recordsTableBody.innerHTML =
        '<tr><td colspan="6" class="empty-state">Loading records...</td></tr>';

    document.getElementById("recordsMessage").textContent = "";

    try {
        const result = await apiRequest("/records");

        let records =
            result.records ?? result.data ?? [];

        if (typeof result.body === "string") {
            const parsedBody = JSON.parse(result.body);

            records =
                parsedBody.records ?? parsedBody.data ?? [];
        } else if (
            result.body &&
            typeof result.body === "object"
        ) {
            records =
                result.body.records ??
                result.body.data ??
                records;
        }

        if (!Array.isArray(records)) {
            throw new Error(
                "The API did not return a records list."
            );
        }

        currentRecords = records;

        updateStatistics();
        renderRecords();

    } catch (error) {
        recordsTableBody.innerHTML =
            '<tr><td colspan="6" class="empty-state">Unable to load records.</td></tr>';

        document.getElementById("recordsMessage").textContent =
            error.message;

        document.getElementById("recordsMessage").className =
            "message error-message";
    }
}


/* =========================================
   UPDATE STATISTICS
========================================= */

function updateStatistics() {
    document.getElementById("totalRecords").textContent =
        currentRecords.length;

    document.getElementById("publicRecords").textContent =
        currentRecords.filter(
            r => r.accessLevel === "Public"
        ).length;

    document.getElementById("internalRecords").textContent =
        currentRecords.filter(
            r => r.accessLevel === "Internal"
        ).length;

    document.getElementById("confidentialRecords").textContent =
        currentRecords.filter(
            r => r.accessLevel === "Confidential"
        ).length;
}


/* =========================================
   DISPLAY RECORDS
========================================= */

function renderRecords() {
    const searchText =
        document.getElementById("searchInput")
            .value.toLowerCase().trim();

    const selectedFilter =
        document.getElementById("accessFilter").value;

    const filteredRecords = currentRecords.filter(record => {
        const matchesSearch = [
            record.recordName,
            record.department,
            record.description,
            record.createdBy,
            record.recordId
        ].some(value =>
            String(value ?? "")
                .toLowerCase()
                .includes(searchText)
        );

        const matchesFilter =
            selectedFilter === "All" ||
            record.accessLevel === selectedFilter;

        return matchesSearch && matchesFilter;
    });

    if (filteredRecords.length === 0) {
        recordsTableBody.innerHTML =
            '<tr><td colspan="6" class="empty-state">No matching records found.</td></tr>';
    } else {
        recordsTableBody.innerHTML =
            filteredRecords.map(record => {
                const accessClass =
                    record.accessLevel === "Public"
                        ? "badge-public"
                        : record.accessLevel === "Internal"
                            ? "badge-internal"
                            : "badge-confidential";

                let actionButtons = `
                    <button class="action-button"
                        data-action="view"
                        data-id="${escapeHTML(record.recordId)}">
                        View
                    </button>
                `;

                if (
                    currentRole === "Admin" ||
                    currentRole === "Editor"
                ) {
                    actionButtons += `
                        <button class="action-button"
                            data-action="edit"
                            data-id="${escapeHTML(record.recordId)}">
                            Edit
                        </button>
                    `;
                }

                if (currentRole === "Admin") {
                    actionButtons += `
                        <button class="action-button delete"
                            data-action="delete"
                            data-id="${escapeHTML(record.recordId)}">
                            Delete
                        </button>
                    `;
                }

                return `
                    <tr>
                        <td>${escapeHTML(record.recordName)}</td>
                        <td>${escapeHTML(record.department)}</td>
                        <td>${escapeHTML(record.description)}</td>
                        <td>
                            <span class="access-badge ${accessClass}">
                                ${escapeHTML(record.accessLevel)}
                            </span>
                        </td>
                        <td>${escapeHTML(record.createdBy)}</td>
                        <td>
                            <div class="action-buttons">
                                ${actionButtons}
                            </div>
                        </td>
                    </tr>
                `;
            }).join("");
    }

    document.getElementById("recordCount").textContent =
        filteredRecords.length + " records";
}


/* =========================================
   SEARCH AND FILTER
========================================= */

document.getElementById("searchInput").addEventListener(
    "input",
    renderRecords
);

document.getElementById("accessFilter").addEventListener(
    "change",
    renderRecords
);

document.getElementById("refreshButton").addEventListener(
    "click",
    loadRecords
);


/* =========================================
   ADD RECORD MODAL
========================================= */

document.getElementById("addRecordButton")
    .addEventListener("click", () => {

        if (
            currentRole !== "Admin" &&
            currentRole !== "Editor"
        ) return;

        recordForm.reset();

        document.getElementById("editingRecordId").value = "";
        document.getElementById("modalTitle").textContent =
            "Add new record";

        document.getElementById("saveRecordButton").textContent =
            "Save Record";

        document.getElementById("recordError").textContent = "";

        recordModal.classList.remove("hidden");
    });


/* =========================================
   CLOSE MODALS
========================================= */

function closeRecordModal() {
    recordModal.classList.add("hidden");
}

document.getElementById("closeModalButton")
    .addEventListener("click", closeRecordModal);

document.getElementById("cancelModalButton")
    .addEventListener("click", closeRecordModal);

document.getElementById("closeViewButton")
    .addEventListener("click", () =>
        viewModal.classList.add("hidden")
    );

document.getElementById("closeViewFooterButton")
    .addEventListener("click", () =>
        viewModal.classList.add("hidden")
    );


/* =========================================
   SAVE / UPDATE RECORD
========================================= */

recordForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    if (
        currentRole !== "Admin" &&
        currentRole !== "Editor"
    ) return;

    const recordId =
        document.getElementById("editingRecordId").value;

    const recordData = {
        recordName:
            document.getElementById("recordName").value.trim(),

        department:
            document.getElementById("department").value.trim(),

        description:
            document.getElementById("description").value.trim(),

        accessLevel:
            document.getElementById("accessLevel").value
    };

    if (
        !recordData.recordName ||
        !recordData.department ||
        !recordData.description
    ) {
        document.getElementById("recordError").textContent =
            "Please fill in all fields.";
        return;
    }

    const saveButton =
        document.getElementById("saveRecordButton");

    saveButton.disabled = true;
    saveButton.textContent = "Saving...";

    try {
        if (recordId) {
            await apiRequest(
                "/records/" + encodeURIComponent(recordId),
                "PUT",
                recordData
            );
        } else {
            await apiRequest(
                "/records",
                "POST",
                recordData
            );
        }

        closeRecordModal();

        await loadRecords();

        document.getElementById("recordsMessage").textContent =
            recordId
                ? "Record updated successfully."
                : "Record added successfully.";

        document.getElementById("recordsMessage").className =
            "message success-message";

    } catch (error) {
        document.getElementById("recordError").textContent =
            error.message;
    } finally {
        saveButton.disabled = false;

        saveButton.textContent =
            document.getElementById("editingRecordId").value
                ? "Update Record"
                : "Save Record";
    }
});


/* =========================================
   VIEW RECORD
========================================= */

function viewRecord(record) {
    const content =
        document.getElementById("viewRecordContent");

    const fields = [
        ["Record ID", record.recordId],
        ["Record Name", record.recordName],
        ["Department", record.department],
        ["Description", record.description],
        ["Access Level", record.accessLevel],
        ["Created By", record.createdBy]
    ];

    content.innerHTML = fields.map(([label, value]) => `
        <div class="detail-row">
            <span>${escapeHTML(label)}</span>
            <strong>${escapeHTML(value || "Not available")}</strong>
        </div>
    `).join("");

    viewModal.classList.remove("hidden");
}


/* =========================================
   EDIT RECORD
========================================= */

function editRecord(record) {
    if (
        currentRole !== "Admin" &&
        currentRole !== "Editor"
    ) return;

    recordForm.reset();

    document.getElementById("editingRecordId").value =
        record.recordId;

    document.getElementById("recordName").value =
        record.recordName || "";

    document.getElementById("department").value =
        record.department || "";

    document.getElementById("description").value =
        record.description || "";

    document.getElementById("accessLevel").value =
        record.accessLevel || "Public";

    document.getElementById("modalTitle").textContent =
        "Edit record";

    document.getElementById("saveRecordButton").textContent =
        "Update Record";

    document.getElementById("recordError").textContent = "";

    recordModal.classList.remove("hidden");
}


/* =========================================
   DELETE RECORD
========================================= */

async function deleteRecord(record) {
    if (currentRole !== "Admin") return;

    const confirmed = confirm(
        "Are you sure you want to delete '" +
        record.recordName + "'?"
    );

    if (!confirmed) return;

    try {
        await apiRequest(
            "/records/" + encodeURIComponent(record.recordId),
            "DELETE"
        );

        await loadRecords();

        document.getElementById("recordsMessage").textContent =
            "Record deleted successfully.";

        document.getElementById("recordsMessage").className =
            "message success-message";

    } catch (error) {
        document.getElementById("recordsMessage").textContent =
            error.message;

        document.getElementById("recordsMessage").className =
            "message error-message";
    }
}


/* =========================================
   RECORD ACTION BUTTONS
========================================= */

recordsTableBody.addEventListener("click", function (event) {
    const button =
        event.target.closest("button[data-action]");

    if (!button) return;

    const recordId = button.dataset.id;
    const action = button.dataset.action;

    const record = currentRecords.find(
        item => String(item.recordId) === String(recordId)
    );

    if (!record) return;

    if (action === "view") {
        viewRecord(record);
    }

    if (action === "edit") {
        editRecord(record);
    }

    if (action === "delete") {
        deleteRecord(record);
    }
});


/* =========================================
   NAVIGATION
========================================= */

document.getElementById("dashboardNav")
    .addEventListener("click", () => {

        document.getElementById("breadcrumbTitle")
            .textContent = "Dashboard";

        document.getElementById("dashboardNav")
            .classList.add("active");

        document.getElementById("recordsNav")
            .classList.remove("active");

        document.querySelector(".welcome-section")
            .scrollIntoView({ behavior: "smooth" });
    });

document.getElementById("recordsNav")
    .addEventListener("click", () => {

        document.getElementById("breadcrumbTitle")
            .textContent = "Business Records";

        document.getElementById("recordsNav")
            .classList.add("active");

        document.getElementById("dashboardNav")
            .classList.remove("active");

        document.querySelector(".records-section")
            .scrollIntoView({ behavior: "smooth" });
    });


/* =========================================
   MOBILE SIDEBAR
========================================= */

document.getElementById("menuButton")
    .addEventListener("click", () => {

        document.getElementById("sidebar")
            .classList.toggle("open");
    });


/* =========================================
   LOGOUT
========================================= */

function logout() {
    if (currentUser) {
        currentUser.signOut();
    }

    clearSession();

    loginForm.reset();
    showLoginError("");
    setLoginLoading(false);
}

document.getElementById("logoutButton")
    .addEventListener("click", logout);


/* =========================================
   START APPLICATION
========================================= */

restoreSession();
